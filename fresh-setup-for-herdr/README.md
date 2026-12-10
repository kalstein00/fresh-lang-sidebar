# fresh 환경설정 for herdr

Herdr 데스크톱 터미널에서 Fresh 전용 SVG 아이콘을 표시합니다. 설치 스크립트는 Herdr 앱 홈의 `programs.json`에 `programs.fresh`를 등록하거나 기존 Fresh 항목의 아이콘을 갱신합니다. 실행 래퍼는 Fresh를 열 때 OSC 7501로 `app=fresh`를 보내고, Fresh가 종료되면 상태를 해제합니다.

## 설치

PowerShell 7.3 이상과 Herdr 데스크톱 앱이 필요합니다. Fresh 터미널 편집기는 실행할 호스트의 `PATH`에 있어야 합니다.

```powershell
./fresh-setup-for-herdr/Install-FreshForHerdr.ps1
```

설치 위치는 `-HerdrAppHome`, `HERDR_APP_HOME`, `XDG_CONFIG_HOME/herdr-app`, `~/.config/herdr-app` 순으로 결정됩니다. 먼저 적용 대상을 확인하려면 `-WhatIf`를 붙여 실행하세요. 기존 `programs.json`을 수정할 때 원본을 같은 디렉터리에 `.bak` 파일로 남깁니다.

설치 중에 `programs.json`이 바뀌면 오류가 표시됩니다. 교체 전 오류라면 다시 실행해 최신 설정을 병합하세요. 교체 중 오류가 백업 경로를 알려 주면, 그 파일에 남은 최신 설정을 복원한 뒤 설치를 다시 실행하세요.

## 실행

Herdr 터미널에서 설치 스크립트가 출력한 `Start-Fresh.ps1` 경로를 사용합니다. 기본 설치 경로에서 현재 프로젝트를 여는 예시입니다.

```powershell
pwsh -NoProfile -File "$HOME/.config/herdr-app/custom/fresh/Start-Fresh.ps1" .
```

프로젝트 경로, 파일명, Fresh 옵션은 그대로 넘길 수 있습니다. 예를 들어 `README.md:10`을 넘기면 해당 파일의 10행을 엽니다.

Herdr의 프로그램 아이콘 설정 형식은 공식 문서에서 확인할 수 있습니다. [Herdr Programs](https://github.com/herdrdev/herdr-app/blob/master/defaults/AGENTS.md#programs-programsjson)
