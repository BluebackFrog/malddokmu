import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';

const modelId = 'malddokmu-local';
const cache = new URL('../../.expo/local-model/', import.meta.url);
const maxBodyBytes = 32768;
const args = process.argv.slice(2);
const port = args.length === 0 ? 8085 : Number(args[1]);
if ((args.length && (args.length !== 2 || args[0] !== '--port')) ||
  !Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('Usage: node tools/local-model/server.mjs [--port 8085]');
  process.exit(1);
}

async function loadModel() {
  await access(new URL('transformers-runtime/node_modules/@huggingface/transformers/package.json', cache));
  const require = createRequire(new URL('transformers-runtime/package.json', cache));
  const { env, pipeline, InterruptableStoppingCriteria, StoppingCriteriaList, TextStreamer } = require('@huggingface/transformers');
  env.allowRemoteModels = false;
  const { model, tokenizer } = await pipeline('text-generation', fileURLToPath(new URL('qwen3-onnx/', cache)), {
    device: 'cpu', dtype: 'int8', local_files_only: true,
    session_options: { intraOpNumThreads: Math.min(4, availableParallelism()), interOpNumThreads: 1 },
  });
  function encode(messages) {
    return tokenizer.apply_chat_template(messages, { add_generation_prompt: true, enable_thinking: false, return_dict: true });
  }
  await model.generate({ ...encode([{ role: 'user', content: '안녕하세요.' }]), max_new_tokens: 1, do_sample: false });
  return { model, tokenizer, encode, InterruptableStoppingCriteria, StoppingCriteriaList, TextStreamer };
}

function sendJson(res, status, value) {
  if (res.destroyed) return;
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}

async function readRequest(req) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > maxBodyBytes) {
      req.resume();
      throw new RangeError('Request body too large');
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function validRequest(body) {
  return body?.model === modelId && (body.stream === undefined || typeof body.stream === 'boolean') &&
    (body.max_tokens === undefined || (Number.isInteger(body.max_tokens) && body.max_tokens >= 1 && body.max_tokens <= 160)) &&
    Array.isArray(body.messages) && body.messages.length >= 1 && body.messages.length <= 16 &&
    body.messages.every(m => m && ['system', 'assistant', 'user'].includes(m.role) &&
      typeof m.content === 'string' && m.content.length <= 4000);
}

async function main() {
  const { model, tokenizer, encode, InterruptableStoppingCriteria, StoppingCriteriaList, TextStreamer } = await loadModel();
  let busy = false;
  const server = createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/v1/models') {
      return sendJson(res, 200, { object: 'list', data: [{ id: modelId, object: 'model', owned_by: 'local' }] });
    }
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') return sendJson(res, 404, { error: 'Unknown route' });
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return sendJson(res, 415, { error: 'JSON required' });
    if (Number(req.headers['content-length']) > maxBodyBytes) return sendJson(res, 413, { error: 'Request too large' });
    let body;
    try { body = await readRequest(req); } catch (error) {
      return sendJson(res, error instanceof RangeError ? 413 : 400, { error: 'Invalid request body' });
    }
    if (!validRequest(body)) return sendJson(res, 400, { error: 'Invalid model, messages, or generation options' });
    if (busy) return sendJson(res, 429, { error: 'Model is busy' });
    if (res.destroyed) return;
    busy = true;
    const stop = new InterruptableStoppingCriteria();
    const criteria = new StoppingCriteriaList();
    criteria.push(stop);
    res.once('close', () => { if (!res.writableEnded) stop.interrupt(); });
    const metadata = { id: randomUUID(), created: Math.floor(Date.now() / 1000), model: modelId };
    function sendChunk(delta, finishReason = null) {
      if (res.destroyed) return;
      const value = { ...metadata, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: finishReason }] };
      res.write(`data: ${JSON.stringify(value)}\n\n`);
    }
    const started = Date.now();
    try {
      const input = encode(body.messages);
      const inputLength = input.input_ids.dims[1];
      if (inputLength > 2048) return sendJson(res, 400, { error: 'Input exceeds 2048 tokens' });
      let streamer;
      if (body.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' });
        sendChunk({ role: 'assistant' });
        streamer = new TextStreamer(tokenizer, { skip_prompt: true, callback_function: content => sendChunk({ content }) });
      }
      const output = await model.generate({
        ...input, max_new_tokens: body.max_tokens ?? 160, do_sample: false, repetition_penalty: 1.05,
        stopping_criteria: criteria, streamer,
      });
      if (res.destroyed) return;
      const tokens = output.tolist()[0].slice(inputLength);
      const eos = model.generation_config.eos_token_id;
      const finish = [eos].flat().includes(Number(tokens.at(-1))) ? 'stop' : 'length';
      if (body.stream) {
        sendChunk({}, finish);
        res.end('data: [DONE]\n\n');
      } else {
        const content = tokenizer.decode(tokens, { skip_special_tokens: true });
        sendJson(res, 200, { ...metadata, object: 'chat.completion',
          choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: finish }],
          usage: { prompt_tokens: inputLength, completion_tokens: tokens.length, total_tokens: inputLength + tokens.length },
        });
      }
      console.log(`Generated ${tokens.length} tokens in ${Date.now() - started} ms`);
    } catch {
      if (res.headersSent && !res.destroyed) res.end('data: {"error":"Local generation failed"}\n\ndata: [DONE]\n\n');
      else sendJson(res, 500, { error: 'Local generation failed' });
      console.error('Local generation failed');
    } finally {
      busy = false;
    }
  });
  server.on('error', error => { console.error(error.message); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => console.log(`Serving ${modelId} at http://127.0.0.1:${port}/v1`));
}

main().catch(error => {
  console.error('Could not load the CPU model. Run node tools/local-model/setup.mjs first.', error.message);
  process.exitCode = 1;
});
