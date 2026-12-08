// [Codex 연결] 페이지 전용 $를 함수 안에 두어 수업의 jQuery $와 충돌하지 않게 합니다.
(function () {
'use strict';
const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
const characters = {
  boksil: {name: '복실이', home: '햇살 드는 마당'},
  hodam: {name: '호담이', home: '소나무 숲'},
  dodam: {name: '도담이', home: '숲속 정자'},
  boksoon: {name: '복순 할머니', home: '아늑한 거실'},
  deoksu: {name: '덕수 할아버지', home: '한옥 마루'}
};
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
let activeScene = -1;

function setScene(index, force = false) {
  const step = steps[index];
  if (!step || (!force && index === activeScene)) return;
  activeScene = index;
  const preview = $('.inline-app img', step);
  stage.dataset.screen = step.dataset.screen;
  sceneImage.alt = preview.alt;
  sceneImage.src = preview.src;
  sceneButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
}
function selectCharacter(key, announce = false) {
  const character = characters[key];
  if (!character) return;
  document.body.dataset.character = key;
  $$('[data-closing-companion]').forEach(image => {
    image.classList.toggle('is-selected', image.dataset.closingCompanion === key);
  });
  const room = `assets/optimized/app-scenes/${key}-room.webp`;
  const roomImage = $('#friend-room-image');
  roomImage.src = room;
  roomImage.alt = `${character.home}에서 반겨 주는 ${character.name}의 앱 대화방`;
  $('#friend-room-name').textContent = `${character.name} 대화방`;
  $$('[data-character-select]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.characterSelect === key)));
  steps.forEach(step => {
    const image = $('.inline-app img', step);
    image.src = `assets/optimized/app-scenes/${key}-${step.dataset.screen}.webp`;
    image.alt = `${character.name} · ${step.dataset.imageDescription}`;
  });
  setScene(Math.max(0, activeScene), true);
  if (announce) {
    $('#character-announcement').textContent = `${character.name} 대화방을 보고 있어요.`;
    if (window.matchMedia('(max-width: 799px)').matches) {
      roomImage.focus({preventScroll: true});
      roomImage.scrollIntoView({block: 'start'});
    }
  }
}
$$('[data-character-select]').forEach(button => {
  const key = button.dataset.characterSelect;
  button.addEventListener('click', () => selectCharacter(key, true));
});
selectCharacter(document.body.dataset.character);
function sceneAnchor() {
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
  if (window.matchMedia('(max-width: 799px)').matches) return;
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
