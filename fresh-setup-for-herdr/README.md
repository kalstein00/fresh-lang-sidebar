# Herdr 터미널의 현재 폴더를 Fresh로 열기

Herdr 데스크톱 터미널에서 Fresh 전용 SVG 아이콘을 표시합니다. 설치 스크립트는 Herdr 앱 홈의 `programs.json`에 `programs.fresh`를 등록하거나 기존 Fresh 항목의 아이콘을 갱신합니다. 실행 래퍼는 Fresh를 열 때 OSC 7501로 `app=fresh`를 보내고, Fresh가 종료되면 상태를 해제합니다.

## 설치

PowerShell 7.3 이상과 Herdr 데스크톱 앱이 필요합니다. Fresh 터미널 편집기는 실행할 호스트의 `PATH`에 있어야 합니다. `hfresh` 명령도 설치하려면 Herdr 터미널의 `PATH`에 있는 사용자 디렉터리를 `-CommandDirectory`에 지정합니다.

```powershell
./fresh-setup-for-herdr/Install-FreshForHerdr.ps1 -CommandDirectory "$HOME/.local/bin"
```

설치 위치는 `-HerdrAppHome`, `HERDR_APP_HOME`, `XDG_CONFIG_HOME/herdr-app`, `~/.config/herdr-app` 순으로 결정됩니다. 먼저 적용 대상을 확인하려면 `-WhatIf`를 붙여 실행하세요. 기존 `programs.json`을 수정할 때 원본을 같은 디렉터리에 `.bak` 파일로 남깁니다.

설치 중에 `programs.json`이 바뀌면 오류가 표시됩니다. 교체 전 오류라면 다시 실행해 최신 설정을 병합하세요. 교체 중 오류가 백업 경로를 알려 주면, 그 파일에 남은 최신 설정을 복원한 뒤 설치를 다시 실행하세요.

## 실행

설치 후 Herdr의 PowerShell 터미널에서 `Get-Command hfresh`를 실행해 설치 스크립트가 출력한 `hfresh.ps1` 경로가 선택되는지 확인합니다. 경로가 다르면 `Get-Command hfresh -All`로 같은 이름의 명령과 실행 우선순위를 확인할 수 있습니다.

Herdr의 PowerShell 터미널에서 `hfresh`를 실행하면 현재 폴더를 엽니다.

```powershell
hfresh
hfresh README.md:10
```

프로젝트 경로, 파일명, Fresh 옵션은 그대로 넘길 수 있습니다. `-CommandDirectory` 없이 설치했다면 설치 스크립트가 출력한 `Start-Fresh.ps1` 경로로 실행할 수 있습니다.

## SSH 서버에서 실행

Windows Herdr에는 위의 PowerShell 설치로 아이콘을 등록합니다. Linux 서버에는 [`hfresh.sh`](hfresh.sh)와 [`install-hfresh.sh`](install-hfresh.sh)를 같은 디렉터리에 복사한 뒤, 그 디렉터리에서 설치합니다. 서버에서 `fresh`가 `PATH`에 있어야 합니다.

```sh
sh ./install-hfresh.sh
```

설치 위치는 `$HOME/.local/bin/hfresh`입니다. 같은 실행본이 이미 있으면 그대로 사용하며, 다른 파일이 있으면 설치를 중단합니다. 설치 후 `command -v hfresh`로 이 경로가 선택되는지 확인합니다. `$HOME/.local/bin`이 `PATH`에 없거나 다른 명령이 먼저 잡히면 `"$HOME/.local/bin/hfresh"`로 실행할 수 있습니다.

1. Herdr의 SSH 터미널에서 편집할 디렉터리로 이동해 `hfresh`를 실행합니다.
2. Windows Herdr의 기본 사이드바에서 **Idle** 그룹이 접혀 있으면 클릭해 펼칩니다. Fresh 아이콘이 있는 행을 확인합니다.
3. Fresh를 종료하면 해당 행이 사라지는지 확인합니다.

tmux 안의 상태 전달에는 별도 패스스루 구성이 필요하므로, 먼저 tmux 밖의 SSH 셸에서 확인하세요. **Open Fresh** 웹 탭은 이 터미널 런처를 사용하지 않습니다.

Herdr의 프로그램 아이콘 설정 형식은 공식 문서에서 확인할 수 있습니다. [Herdr Programs](https://github.com/herdrdev/herdr-app/blob/master/defaults/AGENTS.md#programs-programsjson)
