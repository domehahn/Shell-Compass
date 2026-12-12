"""Types into a real zsh and checks the folder list. Set ZSH_ROOT to use an unpacked zsh."""
import fcntl, os, pty, re, select, shutil, signal, struct, sys, tempfile, termios, time

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, '..', 'shell', 'shell-compass.zsh')
ROOT = os.environ.get('ZSH_ROOT')
NAMES = ['src', 'Scripts', 'my app', 'a[b]', "it's", '$(touch pwned)', '-x', 'über', 'many']
UP, DOWN, ENTER, CLEAR = '\x1b[A', '\x1b[B', '\r', '\x15'

top = os.path.realpath(tempfile.mkdtemp())
for name in NAMES + ['.git', 'zz\x1b[31m', 'src/deep er'] + ['many/n%02d' % i for i in range(14)]:
    os.makedirs(os.path.join(top, name), exist_ok=True)
config = tempfile.mkdtemp()
with open(config + '/.zshrc', 'w') as rc:
    if ROOT:
        rc.write(f"module_path=({ROOT}/lib/x86_64-linux-gnu/zsh/5.9)\nfpath=({ROOT}/share/zsh/functions {ROOT}/share/zsh/functions/*(/))\n")
    rc.write(f"PS1='P> '\nHISTFILE=\nHISTSIZE=50\nsource '{SCRIPT}'\ncd '{top}'\n")

pid, fd = pty.fork()
if pid == 0:
    shell = ROOT + '/bin/zsh' if ROOT else '/bin/zsh'
    env = {'ZDOTDIR': config, 'HOME': top, 'TERM': 'xterm', 'LANG': 'en_US.UTF-8' if sys.platform == 'darwin' else 'C.UTF-8', 'PATH': os.environ['PATH']}
    os.execve(shell, ['zsh', '-d', '-i'], env)
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 30, 80, 0, 0))


def read(quiet=0.25, most=5):
    """Everything drawn until the shell is quiet."""
    out, end = b'', time.time() + most
    while time.time() < end and select.select([fd], [], [], quiet)[0]:
        try:
            out += os.read(fd, 65536)
        except OSError:
            break
    return re.sub(r'\x1b\[[0-9;?]*[A-Za-z]|\x1b[=>]', '', out.decode('utf8', 'replace')).replace('\r', '')


def send(*keys):
    """Sends keys one at a time, as a person does, and returns what the last one drew."""
    shown = ''
    for key in keys:
        for part in [key] if key.startswith('\x1b') else key:
            os.write(fd, part.encode())
            shown = read(0.08 if part != ENTER else 0.3)
    return shown


def folder():
    path = send('print -r -- "<$PWD>"', ENTER).split('<')[-1].split('>')[0]
    return os.path.relpath(path, top) if path.startswith('/') else path


def back():
    send(CLEAR, f"cd '{top}'", ENTER)


failed = 0


def check(name, good, shown=''):
    global failed
    failed += not good
    print('ok  ' if good else 'FAIL', name, '' if good else repr(shown)[-700:], flush=True)


try:
    read(1.5, 10)
    shown = send('cd ')
    check('lists folders', all(n in shown for n in ('src', 'Scripts', 'my app', 'über')) and '.git' not in shown and '31m' not in shown, shown)
    send('s', DOWN, ENTER)
    got = folder()
    check('goes to the chosen one', got in ('src', 'Scripts'), got)
    back()

    seen = set()
    for i in range(1, len(NAMES) + 1):
        send('cd ', *[DOWN] * i, ENTER)
        seen.add(folder())
        back()
    check('reaches every folder, whatever its name', seen == set(NAMES), seen ^ set(NAMES))
    check('runs nothing hidden in a name', not any('pwned' in files for _, _, files in os.walk(top)))

    send('cd src/', DOWN, ENTER)
    got = folder()
    check('goes deeper', got == 'src/deep er', got)
    back()
    send('cd ~/ma', DOWN, ENTER)
    got = folder()
    check('knows ~', got == 'many', got)
    shown = send('cd ')
    check('counts a long list', '/14)' in shown, shown)
    send(*[DOWN] * 12, ENTER)
    got = folder()
    check('scrolls', got == 'many/n11', got)
    back()

    send('cd src', ENTER)
    got = folder()
    check('leaves a typed path alone', got == 'src', got)
    back()
    send('cd ', DOWN, UP, 'src', ENTER)
    got = folder()
    check('Up returns to what was typed', got == 'src', got)
    send('echo marker', ENTER)
    shown = send(UP)
    check('Up still shows earlier commands', 'marker' in shown, shown)
finally:
    os.kill(pid, signal.SIGKILL)
    shutil.rmtree(top, ignore_errors=True)
    shutil.rmtree(config, ignore_errors=True)
sys.exit(1 if failed else 0)
