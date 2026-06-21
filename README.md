# Teleterm

> Teleterm is a network operations terminal based on [electerm](https://github.com/electerm/electerm) (MIT), designed for telecom operators.

[![license](https://img.shields.io/github/license/electerm/electerm)](https://github.com/electerm/electerm/blob/master/LICENSE)
[![JavaScript Style Guide](https://img.shields.io/badge/code_style-standard-brightgreen.svg)](https://standardjs.com)

Network operations terminal / SSH / Telnet / Serial / SFTP client (linux, mac, win).

## Features

- Works as a terminal/file manager or ssh/sftp/ftp/telnet/serialport/RDP/VNC/Spice client
- Multi platform (linux, mac, win)
- Multi-language support
- Auth with publicKey + password
- Support Zmodem, ssh tunnel, Trzsz
- Deep link support
- AI assistant integration
- MCP widget integration

## Install

For installation packages, please contact the operations team.

## Known issues

See [GitHub wiki](https://github.com/electerm/electerm/wiki/Know-issues)

## Dev

```bash
# needs nodejs/npm, suggest using nvm to install nodejs/npm
# with nodejs 24.x

git clone git@github.com:electerm/electerm.git
cd electerm
npm config set legacy-peer-deps true
npm i

# start vite dev server, requires port 5570
npm start

# in a separate terminal session run app
npm run app

# code format check
npm run lint

# code format fix
npm run fix
```

## License

[MIT](LICENSE)

> Based on [electerm](https://github.com/electerm/electerm) by ZHAO Xudong, licensed under MIT.
