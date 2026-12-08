'use strict';

const androidPhone = /Android/i.test(navigator.userAgent);
const appleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

if (androidPhone) {
  document.querySelector('[data-install-guide]')?.removeAttribute('hidden');
  // 소개 페이지에서 바로 받아 설치한다. 기기를 모를 때는 설치 안내를 먼저 보여 준다.
  for (const link of document.querySelectorAll('[data-app-download]')) {
    link.href = new URL('downloads/malddokmu.apk', link.href).href;
    link.download = '말똑무.apk';
  }
}
const otherPlatform = document.getElementById(androidPhone ? 'iphone-install' : 'android-install');
if (otherPlatform && (androidPhone || appleMobile)) otherPlatform.hidden = true;
