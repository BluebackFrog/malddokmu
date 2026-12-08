(function () {
  'use strict';

  document.body.insertAdjacentHTML('beforeend', `
    <p id="share-status" class="share-status" role="status"></p>
    <dialog id="share-dialog" class="share-dialog" aria-labelledby="share-dialog-title">
      <h2 id="share-dialog-title">말똑무 링크 공유</h2>
      <label for="share-url">아래 주소를 복사해 가족에게 보내 주세요.</label>
      <input id="share-url" type="url" readonly>
      <form method="dialog"><button class="pill primary" type="submit">닫기</button></form>
    </dialog>
  `);

  const shareUrl = document.querySelector('link[rel="canonical"]').href;
  const shareStatus = document.querySelector('#share-status');
  const shareDialog = document.querySelector('#share-dialog');
  const shareInput = document.querySelector('#share-url');
  let shareNoticeTimer;

  async function sharePage() {
    clearTimeout(shareNoticeTimer);
    shareStatus.textContent = '';

    if (navigator.share) {
      try {
        await navigator.share({ title: '말똑무', text: document.body.dataset.shareText, url: shareUrl });
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      shareStatus.textContent = '링크를 복사했어요. 카카오톡이나 문자에 붙여 넣어 주세요.';
      shareNoticeTimer = setTimeout(() => { shareStatus.textContent = ''; }, 6500);
    } catch {
      shareInput.value = shareUrl;
      shareDialog.showModal();
      shareInput.focus();
      shareInput.select();
    }
  }

  document.querySelectorAll('[data-share]').forEach(button => button.addEventListener('click', sharePage));
})();
