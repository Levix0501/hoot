# Hoot relay

A relay lets a phone or another computer reach a computer that runs Hoot from anywhere. Both connect
out to the relay, which joins the two connections, so neither has to open a port or be in a VPN.

## Run one

Any server that both can reach will do. It needs one open TCP port, and no domain, certificate or
database.

With Docker:

```sh
docker build -t hoot-relay -f relay/Dockerfile https://github.com/Levix0501/hoot.git
docker run -d --name hoot-relay --restart always -p 4678:4678 hoot-relay
```

Or with Node.js 24, in a clone of this repository:

```sh
node relay/main.ts
```

It listens on port 4678, or on another one given after `main.ts`.

Then open **Settings › Computers** in Hoot on the computer to reach, allow other computers to
connect, and type the relay's address in **Relay server**, with the port if it is another one.

Pair the phone app with the QR code that **Pair a Computer…** shows there. From then on it uses the
relay whenever it does not find the computer on its own network. A phone that was paired before gets
to know the relay the next time the two are on the same network. Hoot on other computers does not
connect through a relay yet.

### With a domain

The address can be a name instead of an IP address, such as `relay.example.com`. Each connection then
asks for a name under it, `….relay.example.com`, which needs no DNS record or certificate. That is of
use where a firewall or the server's provider only lets domains through that it knows, or where a
proxy in front of the relay tells by the name what is for it.

## What it can see

The devices encrypt what they send each other, and each checks who the other is. So a relay sees
their IP addresses, which computer is asked for, when, and how much is sent, but not what. It writes
none of this down.

Anyone who can reach a relay can use it between their own devices. That gives them no access to
yours.

## How it works

[`src/shared/relay.ts`](../src/shared/relay.ts) describes what the computers and the relay say to
each other.
