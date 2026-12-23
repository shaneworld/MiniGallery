"""Install and control MiniGallery for the current macOS user."""
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys

label = 'local.minigallery'
domain = f'gui/{os.getuid()}'
service = f'{domain}/{label}'
root = Path(__file__).resolve().parents[1]
plist = Path.home() / 'Library/LaunchAgents' / (label + '.plist')
logs = Path.home() / 'Library/Logs/MiniGallery'
action = sys.argv[1] if len(sys.argv) == 2 else ''

def control(*args):
    subprocess.run(['launchctl', *args], check=True)

if action == 'install':
    node = shutil.which('node')
    if not node or not (root / 'dist/index.html').is_file():
        sys.exit('请先安装 Node.js 并执行 npm run build')
    os.umask(0o077)
    plist.parent.mkdir(exist_ok=True, parents=True)
    logs.mkdir(exist_ok=True, parents=True)
    env = {key: os.environ[key] for key in ('PORT','MINIGALLERY_ROOT') if os.environ.get(key)}
    env['PATH'] = str(Path(sys.executable).parent) + ':/usr/bin:/bin:/usr/sbin:/sbin'
    config = dict(Label=label, EnvironmentVariables=env, ProgramArguments=[node, str(root / 'server/index.ts')],
                  WorkingDirectory=str(root), RunAtLoad=True, KeepAlive=True,
                  ThrottleInterval=15, StandardOutPath=str(logs/'server.log'),
                  StandardErrorPath=str(logs/'error.log'))
    with plist.open('xb') as file:
        plistlib.dump(config, file)
    control('bootstrap', domain, str(plist))
elif action == 'start':
    control('bootstrap', domain, str(plist))
elif action == 'restart':
    control('kickstart', '-k', service)
elif action == 'status':
    control('print', service)
elif action in ('stop', 'uninstall'):
    if subprocess.run(['launchctl','print',service],stdout=subprocess.DEVNULL,
                      stderr=subprocess.DEVNULL).returncode == 0:
        control('bootout', service)
    if action == 'uninstall':
        plist.unlink(missing_ok=True)
else:
    sys.exit('python3 scripts/service.py install|start|restart|status|stop|uninstall')
