// [Codex 연결] 페이지 전용 $를 함수 안에 두어 수업의 jQuery $와 충돌하지 않게 합니다.
(function () {
'use strict';
const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
const characters = {
  boksil: {name: '복실이', home: '햇살 드는 마당', file: '01-boksil.webp', width: 1199, height: 1312},
  hodam: {name: '호담이', home: '소나무 숲', file: '02-hodam.webp', width: 1024, height: 1536},
  dodam: {name: '도담이', home: '숲속 정자', file: '03-dodam.webp', width: 1222, height: 1287},
  boksoon: {name: '복순 할머니', home: '아늑한 거실', file: '05-boksoon.webp', width: 1024, height: 1536},
  deoksu: {name: '덕수 할아버지', home: '한옥 마루', file: '06-deoksu.webp', width: 1024, height: 1536}
};
let activeCharacter = 'boksil';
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
  const preview = $('.inline-app', step);
  stage.dataset.screen = step.dataset.screen;
  sceneImage.alt = $('img', preview).alt;
  sceneImage.src = preview.href;
  sceneLink.href = preview.href;
  sceneButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
}
function updateClosingArtwork() {
  if (!closingArtworkVisible) return;
  const otherFriends = ['hodam', 'boksoon', 'boksil', 'deoksu', 'dodam'].filter(friend => friend !== activeCharacter);
  $$('[data-closing-companion]').forEach((silhouette, index) => {
    const friend = otherFriends[index];
    silhouette.dataset.closingCompanion = friend;
    silhouette.style.setProperty('--friend-art', `url("assets/optimized/${characters[friend].file}")`);
  });
}
function selectCharacter(key, announce = false) {
  const character = characters[key];
  if (!character) return;
  activeCharacter = key;
  document.body.dataset.character = key;
  $$('[data-companion-image]').forEach(image => {
    image.src = `assets/optimized/${character.file}`;
    image.width = character.width;
    image.height = character.height;
  });
  updateClosingArtwork();
  const room = `assets/optimized/app-scenes/${key}-room.webp`;
  const roomLink = $('#friend-room-link');
  roomLink.href = room;
  $('#friend-room-image').src = room;
  $('#friend-room-image').alt = `${character.home}에서 반겨 주는 ${character.name}의 앱 대화방`;
  $('#friend-room-name').textContent = `${character.name} 대화방`;
  $$('[data-character-select]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.characterSelect === key)));
  steps.forEach(step => {
    const preview = $('.inline-app', step);
    const image = $('img', preview);
    preview.href = `assets/optimized/app-scenes/${key}-${step.dataset.screen}.webp`;
    image.src = preview.href;
    image.alt = `${character.name} · ${step.dataset.imageDescription}`;
  });
  setScene(Math.max(0, activeScene), true);
  if (announce) {
    $('#character-announcement').textContent = `${character.name} 대화방을 보고 있어요.`;
    if (window.matchMedia('(max-width: 799px)').matches) {
      roomLink.focus({preventScroll: true});
      roomLink.scrollIntoView({block: 'start'});
    }
  }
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
