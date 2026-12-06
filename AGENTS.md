# Netlify 배포

- 사용자가 Netlify 배포를 명시적으로 요청한 경우에만 배포한다. 일반적인 커밋·GitHub 푸시 요청은 GitHub 반영까지만 진행한다.
- GitHub 푸시로 Netlify가 자동 배포되지 않도록 `netlify.toml`의 `build.ignore` 설정을 유지한다. 배포 요청이 있으면 검증한 버전을 한 번만 수동 배포한다.
