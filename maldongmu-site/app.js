// [Codex 연결] 페이지 전용 $를 함수 안에 두어 수업의 jQuery $와 충돌하지 않게 합니다.
(function () {
'use strict';
const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const characters = {
  boksil: {name: '복실이', description: '마당에서 반겨주는 강아지', title: '반가운 친구 복실이', file: '01-boksil.png', width: 1199, height: 1312, greeting: '“오셨어요? 오늘 이야기가 궁금해요!”', quotes: ['“오늘은 어디 다녀오셨어요?\n그 이야기가 궁금해요!”', '“같이 있으면 더 즐겁죠!\n재미난 이야기 해봐요.”', '“천천히 이야기해 주세요.\n여기서 듣고 있을게요.”']},
  hodam: {name: '호담이', description: '어흥보다 수다가 좋은 호랑이', title: '입담 좋은 친구 호담이', file: '02-hodam.png', width: 1024, height: 1536, greeting: '“어흥~ 놀라셨슈?\n저 수다 떨러 왔어유.”', quotes: ['“오늘 뭐 하셨슈?\n산중엔 소문이 늦게 와유.”', '“끝말잇기 해봐유.\n사과! 먹는 건 아니구유.”', '“천천히 말씀하셔유.\n토끼도 오늘은 안 쫓아유.”']},
  dodam: {name: '도담이', description: '이야기보따리를 푸는 도깨비', title: '능청스러운 친구 도담이', file: '03-dodam.png', width: 1222, height: 1287, greeting: '“반가워유. 오늘은 어땠어유?”', quotes: ['“별일 없던 하루도 좋아유.\n무슨 일이 있었는지 들려줘유.”', '“재미난 얘기\n한 보따리 풀어볼까유?”', '“천천히 말씀하셔유.\n이야기는 서두를 것 없지유.”']},
  boksoon: {name: '복순 할머니', description: '살가운 전라도 이웃', title: '정겨운 친구 복순 할머니', file: '05-boksoon.png', width: 1024, height: 1536, greeting: '“어서 오세요잉. 오늘은 어찌 지내셨어요?”', quotes: ['“오늘 무슨 일 있으셨어요?\n편하게 들려줘요잉.”', '“이야기 나누면 더 재밌지라.\n우리 하나씩 꺼내볼까요?”', '“천천히 말씀하셔도 괜찮아요잉.\n여기서 듣고 있을게요.”']},
  deoksu: {name: '덕수 할아버지', description: '느긋한 경상도 이야기꾼', title: '푸근한 친구 덕수 할아버지', file: '06-deoksu.png', width: 1024, height: 1536, greeting: '“어서 오이소. 오늘 하루는 어땠습니꺼?”', quotes: ['“그 이야기 참 좋네예.\n조금 더 들려주이소.”', '“같이 웃으면 더 좋지예.\n재미난 이야기 하나 해드릴까예?”', '“급할 거 있습니꺼.\n천천히 말씀해 주이소.”']}
};
let activeCharacter = 'hodam';
if ('IntersectionObserver' in window) {
  document.documentElement.classList.add('js-motion');
  const observer = new IntersectionObserver(entries => entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    entry.target.classList.add('is-visible');
    observer.unobserve(entry.target);
  }), {threshold: 0.12});
  $$('.reveal').forEach(element => observer.observe(element));
}
// 소개용 앱 화면만 전환합니다. 마지막 체험 데모와 음성·입력 기능은 복원하지 않습니다.
const scenes = [
  {name: 'voice', label: '말로 건네는 첫마디', highlight: 'mic', mode: 'talk', pose: '이야기에 귀 기울이는 모습'},
  {name: 'character', label: '마음이 가는 친구와 함께', highlight: 'character', mode: 'talk', pose: '반갑게 인사하는 모습'},
  {name: 'presets', label: '오늘은 어떤 이야기를 해볼까요?', highlight: 'presets', mode: 'word', pose: '사과를 들고 끝말잇기를 제안하는 모습'},
  {name: 'read', label: '큰 글씨로 쉽고 편하게', highlight: 'response', mode: 'talk', pose: '편안하게 이야기를 듣는 모습'}
];
const characterSettings = {
  boksil: '햇살 드는 마당',
  hodam: '소나무 숲',
  dodam: '숲속 정자',
  boksoon: '아늑한 거실',
  deoksu: '한옥 마루'
};
const steps = $$('.story-step');
const sceneButtons = $$('[data-scene-select]');
const stage = $('.device-stage');
const sceneCharacter = $('#scene-character');
const sceneArtworkCache = new Map();
let artworkRequest = 0;
let activeScene = -1;
let sceneArtworkVisible = !('IntersectionObserver' in window);
let closingArtworkVisible = !('IntersectionObserver' in window);
function loadSceneArtwork(key) {
  if (sceneArtworkCache.has(key)) return sceneArtworkCache.get(key);
  const entry = {image: new Image(), url: `assets/character-scenes/phone-${key}.webp`, ready: false};
  entry.image.decoding = 'async';
  entry.image.src = entry.url;
  entry.promise = entry.image.decode().then(() => {
    entry.ready = true;
    return true;
  }).catch(() => {
    sceneArtworkCache.delete(key);
    return false;
  });
  sceneArtworkCache.set(key, entry);
  return entry;
}
function setSceneArtwork(key, index) {
  const request = ++artworkRequest;
  const entry = loadSceneArtwork(key);
  if (sceneCharacter.dataset.character !== key) {
    sceneCharacter.dataset.artwork = 'loading';
    sceneCharacter.style.backgroundImage = 'none';
  }
  sceneCharacter.dataset.character = key;
  sceneCharacter.setAttribute('aria-label', `${characters[key].name} 캐릭터`);
  const showArtwork = loaded => {
    // 빠르게 캐릭터나 장면을 바꿔도 늦게 도착한 이전 그림을 표시하지 않습니다.
    if (request !== artworkRequest) return;
    if (!loaded) {
      sceneCharacter.dataset.artwork = 'fallback';
      return;
    }
    sceneCharacter.style.backgroundImage = `url("${entry.url}")`;
    sceneCharacter.style.aspectRatio = `${entry.image.naturalWidth} / ${entry.image.naturalHeight}`;
    sceneCharacter.style.backgroundPosition = `${(index % 2) * 100}% ${Math.floor(index / 2) * 100}%`;
    sceneCharacter.dataset.artwork = 'ready';
    sceneCharacter.dataset.pose = scenes[index].name;
    sceneCharacter.setAttribute('aria-label', `${characters[key].name}: ${characterSettings[key]}에서 ${scenes[index].pose}`);
    sceneCharacter.getAnimations().forEach(animation => animation.cancel());
    if (!reducedMotion.matches) {
      sceneCharacter.animate([{opacity: .78}, {opacity: 1}], {duration: 240, easing: 'ease-out'});
    }
  };
  if (entry.ready) showArtwork(true);
  else entry.promise.then(showArtwork);
}
function setScene(index, force = false) {
  if ((!force && index === activeScene) || !scenes[index]) return;
  activeScene = index;
  const scene = scenes[index];
  const character = characters[activeCharacter];
  stage.dataset.scene = scene.name;
  stage.dataset.highlight = scene.highlight;
  stage.dataset.mode = scene.mode;
  $('#scene-kicker').textContent = scene.label;
  const quote = $('#scene-quote');
  if (scene.name === 'character') {
    quote.textContent = character.greeting;
  } else if (scene.name === 'presets') {
    quote.textContent = activeCharacter === 'hodam' ? character.quotes[1] : '끝말잇기 해볼까요?\n제가 먼저, 사과!';
  } else if (scene.name === 'read') {
    quote.textContent = character.quotes[2];
  } else {
    quote.textContent = character.quotes[0];
  }
  if (sceneArtworkVisible) setSceneArtwork(activeCharacter, index);
  quote.classList.remove('scene-enter');
  requestAnimationFrame(() => quote.classList.add('scene-enter'));
  sceneButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
}
function updateClosingArtwork() {
  if (!closingArtworkVisible) return;
  const otherFriends = ['boksil', 'boksoon', 'hodam', 'deoksu', 'dodam'].filter(friend => friend !== activeCharacter);
  $$('[data-closing-companion]').forEach((silhouette, index) => {
    const friend = otherFriends[index];
    silhouette.dataset.closingCompanion = friend;
    silhouette.style.setProperty('--friend-art', `url("assets/optimized/${characters[friend].file.replace('.png', '.webp')}")`);
  });
}
function selectCharacter(key, announce = false) {
  const character = characters[key];
  if (!character) return;
  activeCharacter = key;
  document.body.dataset.character = key;
  $$('[data-companion-image]').forEach(image => {
    image.src = `assets/optimized/${character.file.replace('.png', '.webp')}`;
    image.width = character.width;
    image.height = character.height;
    image.alt = image.dataset.companionImage === 'decorative' ? '' : `${character.description} ${character.name}`;
  });
  updateClosingArtwork();
  $('#friend-greeting').textContent = character.greeting;
  $('#friend-description').textContent = character.description;
  $('#friend-name').textContent = character.title;
  $$('[data-character-select]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.characterSelect === key)));
  setScene(Math.max(0, activeScene), true);
  if (announce) $('#character-announcement').textContent = `${character.name}의 모습을 보고 있어요. ${character.greeting}`;
}
$$('[data-character-select]').forEach(button => {
  const key = button.dataset.characterSelect;
  button.addEventListener('pointerenter', () => { if (sceneArtworkVisible) loadSceneArtwork(key); });
  button.addEventListener('focus', () => { if (sceneArtworkVisible) loadSceneArtwork(key); });
  button.addEventListener('click', () => selectCharacter(key, true));
});
// Lower sections must not compete with the first picture for mobile bandwidth.
if ('IntersectionObserver' in window) {
  const artworkObserver = new IntersectionObserver(entries => entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    if (entry.target === stage) {
      sceneArtworkVisible = true;
      setSceneArtwork(activeCharacter, Math.max(0, activeScene));
    } else {
      closingArtworkVisible = true;
      updateClosingArtwork();
    }
    artworkObserver.unobserve(entry.target);
  }), {rootMargin: '500px'});
  artworkObserver.observe(stage);
  artworkObserver.observe($('.closing-friends'));
}
selectCharacter(activeCharacter);
function sceneAnchor() {
  // 모바일에서는 고정된 휴대폰 아래에 보이는 설명을 기준으로 장면을 고릅니다.
  if (innerWidth < 800) {
    return Math.min(innerHeight - 70, innerHeight * 0.8);
  }
  return innerHeight * 0.54;
}
sceneButtons.forEach(button => button.addEventListener('click', () => {
  const index = Number(button.dataset.sceneSelect);
  const box = steps[index].getBoundingClientRect();
  setScene(index);
  scrollTo({top: Math.max(0, scrollY + box.top + box.height * .45 - sceneAnchor()), behavior: reducedMotion.matches ? 'instant' : 'smooth'});
}));
let scrollQueued = false;
function updateScroll() {
  scrollQueued = false;
  const total = document.documentElement.scrollHeight - innerHeight;
  document.documentElement.style.setProperty('--page-progress', total > 0 ? Math.min(1, Math.max(0, scrollY / total)) : 0);
  $('.header').classList.toggle('scrolled', scrollY > 30);
  let closest = 0, distance = Infinity;
  steps.forEach((step, index) => {
    const box = step.getBoundingClientRect();
    const next = Math.abs(box.top + box.height * .45 - sceneAnchor());
    if (next < distance) {closest = index; distance = next;}
  });
  setScene(closest);
}
function queueScroll() {
  if (scrollQueued) return;
  scrollQueued = true;
  requestAnimationFrame(updateScroll);
}
addEventListener('scroll', queueScroll, {passive: true});
addEventListener('resize', queueScroll);
reducedMotion.addEventListener('change', queueScroll);
updateScroll();

const menu = $('#mobile-menu');
const menuToggle = $('.menu-toggle');
function closeMenu() {
  menu.hidden = true;
  menuToggle.setAttribute('aria-expanded', 'false');
  menuToggle.setAttribute('aria-label', '메뉴 열기');
}
menuToggle.addEventListener('click', () => {
  const open = menuToggle.getAttribute('aria-expanded') !== 'true';
  menuToggle.setAttribute('aria-expanded', String(open));
  menuToggle.setAttribute('aria-label', open ? '메뉴 닫기' : '메뉴 열기');
  menu.hidden = !open;
});
$$('a', menu).forEach(link => link.addEventListener('click', closeMenu));
addEventListener('keydown', event => {
  if (event.key === 'Escape' && !menu.hidden) {closeMenu(); menuToggle.focus();}
});
addEventListener('resize', () => {if (innerWidth >= 800) closeMenu();});

})();
