// [Codex 연결] 페이지 전용 $를 함수 안에 두어 수업의 jQuery $와 충돌하지 않게 합니다.
(function () {
'use strict';
const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
const characters = {
  boksil: {name: '복실이', description: '마당에서 반겨주는 강아지', title: '반가운 친구 복실이', file: '01-boksil.png', width: 1199, height: 1312, greeting: '“오셨어요? 오늘 이야기가 궁금해요!”'},
  hodam: {name: '호담이', description: '어흥보다 수다가 좋은 호랑이', title: '입담 좋은 친구 호담이', file: '02-hodam.png', width: 1024, height: 1536, greeting: '“어흥~ 놀라셨슈?\n저 수다 떨러 왔어유.”'},
  dodam: {name: '도담이', description: '이야기보따리를 푸는 도깨비', title: '능청스러운 친구 도담이', file: '03-dodam.png', width: 1222, height: 1287, greeting: '“반가워유. 오늘은 어땠어유?”'},
  boksoon: {name: '복순 할머니', description: '살가운 전라도 이웃', title: '정겨운 친구 복순 할머니', file: '05-boksoon.png', width: 1024, height: 1536, greeting: '“어서 오세요잉. 오늘은 어찌 지내셨어요?”'},
  deoksu: {name: '덕수 할아버지', description: '느긋한 경상도 이야기꾼', title: '푸근한 친구 덕수 할아버지', file: '06-deoksu.png', width: 1024, height: 1536, greeting: '“어서 오이소. 오늘 하루는 어땠습니꺼?”'}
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
const steps = $$('.story-step');
const sceneButtons = $$('[data-scene-select]');
const stage = $('.device-stage');
const sceneImage = $('#scene-image');
const sceneLink = $('#scene-link');
let activeScene = -1;
let closingArtworkVisible = !('IntersectionObserver' in window);

function setScene(index, force = false) {
  const step = steps[index];
  if (!step || (!force && index === activeScene)) return;
  activeScene = index;
  const screen = step.dataset.screen;
  const src = `assets/optimized/app-scenes/${activeCharacter}-${screen}.webp`;
  stage.dataset.screen = screen;
  sceneImage.alt = `${characters[activeCharacter].name} · ${step.dataset.imageDescription}`;
  sceneImage.src = src;
  sceneLink.href = src;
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
  button.addEventListener('click', () => selectCharacter(key, true));
});
// Lower sections must not compete with the first picture for mobile bandwidth.
if ('IntersectionObserver' in window) {
  const artworkObserver = new IntersectionObserver(entries => entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    closingArtworkVisible = true;
    updateClosingArtwork();
    artworkObserver.unobserve(entry.target);
  }), {rootMargin: '500px'});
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
  scrollTo({top: Math.max(0, scrollY + box.top + box.height * .45 - sceneAnchor()), behavior: 'instant'});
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
