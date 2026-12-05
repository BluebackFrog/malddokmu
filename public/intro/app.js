(() => {
  const friends = {
    boksil: { home: '햇살 드는 마당', greeting: '오셨어요? 오늘 이야기가 궁금해요!', alt: '빨간 목수건을 두른 강아지 복실이' },
    hodam: { home: '소나무 숲', greeting: '어흥~ 놀라셨슈? 저 수다 떨러 왔어유.', alt: '소나무 숲에 앉은 호랑이 호담이' },
    dodam: { home: '숲속 정자', greeting: '반가워유. 오늘은 어땠어유?', alt: '정자에 앉은 도깨비 도담이' },
    boksoon: { home: '아늑한 거실', greeting: '어서 오세요잉. 오늘은 어찌 지내셨어요?', alt: '거실 의자에 앉아 있는 복순 할머니' },
    deoksu: { home: '한옥 마루', greeting: '어서 오이소. 오늘 하루는 어땠습니꺼?', alt: '한옥 마루의 덕수 할아버지' },
  };
  const picker = document.getElementById('picker');
  const choices = picker.querySelectorAll('button');
  const room = document.getElementById('room');
  const resident = document.getElementById('resident');

  for (const choice of choices) {
    choice.addEventListener('click', () => {
      const id = choice.dataset.friend;
      const friend = friends[id];
      room.src = './assets/' + id + '-room.webp';
      resident.src = './assets/' + id + '.webp';
      resident.alt = friend.alt;
      document.getElementById('friend-name').textContent = choice.textContent.trim();
      document.getElementById('friend-home').textContent = friend.home;
      document.getElementById('greeting').textContent = friend.greeting;
      document.getElementById('spoken-greeting').textContent = friend.greeting;
      for (const button of choices) button.setAttribute('aria-pressed', String(button === choice));
    });
  }
  picker.hidden = false;

  const navigation = document.querySelector('.scene-links');
  const links = [...navigation.querySelectorAll('a')];
  const scenes = links.map(link => document.getElementById(link.hash.slice(1)));
  const activeScreen = document.getElementById('active-screen');
  let currentScene;
  let scheduled = false;

  function updateScene() {
    scheduled = false;
    const readingLine = Math.max(navigation.offsetHeight + 16, window.innerHeight * 0.42);
    let next = 0;
    for (let i = 1; i < scenes.length; i++) {
      if (scenes[i].getBoundingClientRect().top > readingLine) break;
      next = i;
    }
    if (next === currentScene) return;
    if (currentScene !== undefined) links[currentScene].removeAttribute('aria-current');
    links[next].setAttribute('aria-current', 'step');
    activeScreen.src = scenes[next].querySelector('img').src;
    currentScene = next;
  }

  function scheduleUpdate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(updateScene);
  }
  document.documentElement.classList.add('enhanced');
  window.addEventListener('scroll', scheduleUpdate, { passive: true });
  window.addEventListener('resize', scheduleUpdate);
  window.addEventListener('pageshow', scheduleUpdate);
  updateScene();
})();
