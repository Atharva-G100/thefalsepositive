---
title: "El Bandito"
ctf: "TryHackMe"
category: "machine"
date: "2026-11-30"
description: "A web challenge combining SSRF, WebSocket upgrade request smuggling, and HTTP/2 desynchronization to reach admin endpoints and capture a bot's flag cookie."
tags: ["Web", "SSRF", "Request Smuggling", "WebSocket", "HTTP/2", "H2.CL"]
---

> Recovered credentials, flag values, and session cookies are redacted. HTTP request excerpts use session placeholders; they are not byte-identical copies of the original requests.

El Bandito had two different web-facing services and two request-smuggling stages. On port 8080, I found a service-status endpoint that accepted a URL. I used it to reach a local server returning an upgrade response, then appended requests for protected backend endpoints. That exposed the admin credentials and the first flag.

The credentials opened a separate chat application served over HTTPS on port 80. There, I tested a content-length mismatch in HTTP/2, queued an incomplete request, and eventually captured a bot's request inside the stored chat messages. Its cookie contained the second flag.

The unsuccessful requests mattered here: the normal WebSocket handshake failed, several SSRF destinations returned connection errors, and the second stage involved both a 405 response and a temporary 503 before the final capture.

## 1. Initial enumeration

### RustScan and Nmap

I started with RustScan and passed `-A` to Nmap:

```bash
┌──(kali㉿kali)-[~/Desktop/thm/el-bandito]
└─$ rustscan -a 10.49.145.153 -u 5000 -- -A
.----. .-. .-. .----..---.  .----. .---.   .--.  .-. .-.
| {}  }| { } |{ {__ {_   _}{ {__  /  ___} / {} \ |  `| |
| .-. \| {_} |.-._} } | |  .-._} }\     }/  /\  \| |\  |
`-' `-'`-----'`----'  `-'  `----'  `---' `-'  `-'`-' `-'
The Modern Day Port Scanner.
________________________________________
: http://discord.skerritt.blog         :
: https://github.com/RustScan/RustScan :
 --------------------------------------
RustScan: Where scanning meets swagging. 😎

[~] The config file is expected to be at "/home/kali/.rustscan.toml"
[~] Automatically increasing ulimit value to 5000.
Open 10.49.145.153:22
Open 10.49.145.153:80
Open 10.49.145.153:631
Open 10.49.145.153:8080
```

The scan identified four open TCP ports:

| Port | Service / software | What I found |
| --- | --- | --- |
| 22 | OpenSSH 8.2p1 | SSH service on Ubuntu |
| 80 | El Bandito Server over TLS | Custom web service, despite using port 80 |
| 631 | CUPS 2.4.12 | Printing service; page returned Forbidden |
| 8080 | nginx | Bandit-Coin web application; later responses exposed a backend context on 8081 |

<details>
<summary>Full recorded Nmap output</summary>

```text
PORT     STATE SERVICE  REASON         VERSION
22/tcp   open  ssh      syn-ack ttl 62 OpenSSH 8.2p1 Ubuntu 4ubuntu0.13 (Ubuntu Linux; protocol 2.0)
| ssh-hostkey:
|   3072 4b:ca:a7:f7:bc:b9:f6:00:44:19:ee:c1:cf:31:e6:b5 (RSA)
| ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABgQCidpG9jSflGNyMN9V87fUKhNLVd8cAtIMruFPhL98IIhDOHRDYlJzdxMEEIC0xXM0nhBHiIhfBEa1pq7GDQP0pB+82m6r+cjHKSAqqocvlWvHSaQEoobUfV/227QwgftrT3/hV20KpYhCgt1RGOdu9U8uKhBNtstOlnLwtBIjvSNp8MyLw1+cOrZbBd6UcrOzzb/AwND6DKX+a3O5wnxN/fXVBkl5uLGKKSp6VAWVt8Z4mkJ5tP9gVgLL7bXORvDBvCrc+0GopZoiYAzTWGrVfD81VoMPqknMVwG41sha6MuGGzEBM9G2YeDugkPNsbQIZQfqmszudrw4LCeIYZkPuM0qkJm8TzRg1cYZ5CIqSNL0hOzhti4YQ1AtUkcfURNOSMGms01tlRKrABW32IIjt4reCZ40KXacPZAIDUkKEOaN/F2ksLg498uxHFkDhO1w1LQP+sgzaT1SKlOKkyPWWZYPIS7cW6oxiwF0QmGzcNacIXR2M5g1qTTKPAN5faLk=
|   256 1a:e1:7c:a1:42:a1:ba:5b:c8:b2:2b:a1:22:59:63:ac (ECDSA)
| ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBGkf8kkd9t/oHPFI68e+MMCPoqZgJmhBbwD/vy5TTftRMny4NL4UNZckWz4vImkwNqmMdb3gj8FDEeVWAxyfhQ8=
|   256 56:cb:b2:36:48:29:63:ab:bd:0a:ab:cc:76:e0:43:d7 (ED25519)
|_ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPTiMTJRraP5BnRIlCwoh73iNvf0i4KgboQNFmxw+cly
80/tcp   open  ssl/http syn-ack ttl 61 El Bandito Server
|_http-server-header: El Bandito Server
|_ssl-date: TLS randomness does not represent time
| ssl-cert: Subject: commonName=localhost
| Subject Alternative Name: DNS:localhost
| Issuer: commonName=localhost
| Public Key type: rsa
| Public Key bits: 2048
| Signature Algorithm: sha256WithRSAEncryption
| Not valid before: 2021-04-10T06:51:56
| Not valid after:  2031-04-08T06:51:56
| MD5:     b27d 890a f042 b213 5197 0a59 8e7d 7032
| SHA-1:   c7ef 94a2 c156 0d67 0228 3e0e ec9d 208b 1ef7 2610
| SHA-256: 0773 4992 1dba 1e33 8942 7673 02f7 0a64 c3e7 ffad 7fdf b454 e219 b641 ee50 eca3
| -----BEGIN CERTIFICATE-----
| MIIC2TCCAcGgAwIBAgIURBblAejJw5ScYoNqRPbL4wjFDX0wDQYJKoZIhvcNAQEL
| BQAwFDESMBAGA1UEAwwJbG9jYWxob3N0MB4XDTIxMDQxMDA2NTE1NloXDTMxMDQw
| ODA2NTE1NlowFDESMBAGA1UEAwwJbG9jYWxob3N0MIIBIjANBgkqhkiG9w0BAQEF
| AAOCAQ8AMIIBCgKCAQEA1IGvkDTK2XXvNxpEVtjI2IaOL92aEiF6Jf7e0F5RNLa7
| duXZ6A/R5ZAGLbiAZez8YWrcQ4kTQe6NJ+MfteA0uhoXv+I4D8ZlKPxhgRU9FKFB
| x0LJjZLqISdw7QJSqpCd1swAtX+v9TbRrXxmoAW1G/Ym9reeJk/0DE4SZlyehrFA
| KKbmtnxYYaGp1ntM+uPMY4jAu0YrEW99sPfYlalgPTTQB7g79Ee0QEud3+dZXKCI
| qgEOmOmJ9Xlxpg7ETyd+h3piBtCZAQdtAeHBOOcQknERCYGYZh9dG7rNzET2Ek+b
| 7xlKd9DYHivRAjoJnZs17qlfJNt/vYC8NK/eJpjsMwIDAQABoyMwITAJBgNVHRME
| AjAAMBQGA1UdEQQNMAuCCWxvY2FsaG9zdDANBgkqhkiG9w0BAQsFAAOCAQEAHeuL
| DWTNT+UZfRnvujyxEXUbxOyOnbXsF8pjEFkQez7MBJcpPpOh3Wyqp8CdilDfPmLc
| 5i3yw62yrOTo0p93dY+Cq7SW5G5MABY0caGFFmsVi9G/eFs8AQt+34uWj0V0dimO
| BdvLjfXe/q+YLfpJQgfcm6Xk32X0rOPBaE9b1uIabJUMUyq4fpDkCjhor8xV0vvu
| 8ga4weYUAY0XJxxdPIT/VL6Y3qJooY0AQHrDsYBhogbwbCpXVuqtPgyMR2QcqRDG
| cpjjdmLH+E5ecB7qsqRmwH1iDssf67+5/AX1pWOQI67K6UBS7PaWQAMZ7gOgq+xu
| ptK8Vhti1lPidVjeeQ==
|_-----END CERTIFICATE-----
|_http-title: Site doesn't have a title (text/html; charset=utf-8).
| http-methods:
|_  Supported Methods: POST HEAD OPTIONS GET
| fingerprint-strings:
|   FourOhFourRequest:
|     HTTP/1.1 404 NOT FOUND
|     Date: Wed, 25 Nov 2026 15:38:54 GMT
|     Content-Type: text/html; charset=utf-8
|     Content-Length: 207
|     Content-Security-Policy: default-src 'self'; script-src 'self'; object-src 'none';
|     X-Content-Type-Options: nosniff
|     X-Frame-Options: SAMEORIGIN
|     X-XSS-Protection: 1; mode=block
|     Feature-Policy: microphone 'none'; geolocation 'none';
|     Age: 0
|     Server: El Bandito Server
|     Connection: close
|     <!doctype html>
|     <html lang=en>
|     <title>404 Not Found</title>
|     <h1>Not Found</h1>
|     <p>The requested URL was not found on the server. If you entered the URL manually please check your spelling and try again.</p>
|   GetRequest:
|     HTTP/1.1 200 OK
|     Date: Wed, 25 Nov 2026 15:38:04 GMT
|     Content-Type: text/html; charset=utf-8
|     Content-Length: 58
|     Content-Security-Policy: default-src 'self'; script-src 'self'; object-src 'none';
|     X-Content-Type-Options: nosniff
|     X-Frame-Options: SAMEORIGIN
|     X-XSS-Protection: 1; mode=block
|     Feature-Policy: microphone 'none'; geolocation 'none';
|     Age: 0
|     Server: El Bandito Server
|     Accept-Ranges: bytes
|     Connection: close
|     nothing to see <script src='/static/messages.js'></script>
|   HTTPOptions:
|     HTTP/1.1 200 OK
|     Date: Wed, 25 Nov 2026 15:38:04 GMT
|     Content-Type: text/html; charset=utf-8
|     Content-Length: 0
|     Allow: POST, HEAD, OPTIONS, GET
|     Content-Security-Policy: default-src 'self'; script-src 'self'; object-src 'none';
|     X-Content-Type-Options: nosniff
|     X-Frame-Options: SAMEORIGIN
|     X-XSS-Protection: 1; mode=block
|     Feature-Policy: microphone 'none'; geolocation 'none';
|     Age: 0
|     Server: El Bandito Server
|     Accept-Ranges: bytes
|     Connection: close
|   RTSPRequest:
|_    HTTP/1.1 400 Bad Request

631/tcp  open  ipp      syn-ack ttl 62 CUPS 2.4
| http-methods:
|_  Supported Methods: GET HEAD POST OPTIONS
|_http-server-header: CUPS/2.4 IPP/2.1
|_http-title: Forbidden - CUPS v2.4.12

8080/tcp open  http     syn-ack ttl 61 nginx
|_http-favicon: Spring Java Framework
|_http-title: Site doesn't have a title (application/json;charset=UTF-8).
```

</details>

The target address changed from `10.49.145.153` to `10.49.170.136` between captures. I have kept the addresses shown in the original commands and screenshots.

## 2. Mapping the web services

### Bandit-Coin on port 8080

Port 8080 served the Bandit-Coin homepage.

![Bandit-Coin homepage on port 8080](<../../assets/writeups/thm-el-bandito/Pasted image 20261125212846.png>)

The Services page at `/services.html` listed two hostnames: `bandito.websocket.thm` as **OFFLINE**, and `bandito.public.thm` as **ONLINE**.

![Service-status page listing the WebSocket and public hostnames](<../../assets/writeups/thm-el-bandito/Pasted image 20261125213023.png>)

The application also had a **Burn Token** page at `/burn.html`, accepting a token address and an amount.

![Burn Token form](<../../assets/writeups/thm-el-bandito/Pasted image 20261125213223.png>)

### CUPS on port 631

The page on port 631 returned **Forbidden**.

![Forbidden response from the service on port 631](<../../assets/writeups/thm-el-bandito/Pasted image 20261125213921.png>)

I was not familiar with the port, so I looked it up. The result matched the CUPS/IPP service already identified by Nmap. I did not find a way forward through it during this solve.

![Port 631 lookup captured during enumeration](<../../assets/writeups/thm-el-bandito/Pasted image 20261125214006.png>)

### Port 80 was serving HTTPS

My first attempt to open port 80 as ordinary HTTP failed.

![Initial connection-refused page when trying ordinary HTTP](<../../assets/writeups/thm-el-bandito/Pasted image 20261125214843.png>)

The same mistake affected the first directory-enumeration attempt:

```text
┌──(kali㉿kali)-[~/Desktop/thm/el-bandito]
└─$ dirsearch -u http://10.49.145.153:80
/usr/lib/python3/dist-packages/dirsearch/dirsearch.py:23: DeprecationWarning: pkg_resources is deprecated as an API. See https://setuptools.pypa.io/en/latest/pkg_resources.html
  from pkg_resources import DistributionNotFound, VersionConflict

  _|. _ _  _  _  _ _|_    v0.4.3
 (_||| _) (/_(_|| (_| )

Extensions: php, aspx, jsp, html, js | HTTP method: GET | Threads: 25 | Wordlist size: 11460

Output File: /home/kali/Desktop/thm/el-bandito/reports/http_10.49.145.153_80/_26-11-25_11-19-38.txt

Target: http://10.49.145.153/

[11:19:38] Starting:

There was a problem in the request to: http://10.49.145.153/

Task Completed
```

Rechecking the scan showed `ssl/http` on port 80. Opening `https://10.49.145.153:80/` worked and returned a small page saying “nothing to see”.

![Minimal page returned by HTTPS on port 80](<../../assets/writeups/thm-el-bandito/Pasted image 20261125215444.png>)

The page source referenced `/static/messages.js`.

![Page source referencing the chat JavaScript](<../../assets/writeups/thm-el-bandito/Pasted image 20261125215503.png>)

### Chat JavaScript and HTTPS enumeration

The JavaScript implemented a chat interface with conversations named `JACK` and `OLIVER`. It fetched messages from `/getMessages` and submitted messages to `/send_message` using an `application/x-www-form-urlencoded` body beginning with `data=`.

The `msg` query parameter affected whether the frontend locally labelled a message as coming from `Bot`. I also noted the use of `innerHTML` when rendering messages. That was an observation about the code, not a confirmed XSS exploit in this solve.

<details>
<summary>Recorded chat JavaScript</summary>

```js
document.addEventListener("DOMContentLoaded", function () {
	const discussions = document.querySelectorAll(".discussion");
	const messagesChat = document.querySelector(".messages-chat");
	const headerName = document.querySelector(".header-chat .name");
	const writeMessageInput = document.querySelector(".write-message");
	let userMessages = {
		JACK: [],
		OLIVER: [],
	};

	// Function to fetch messages from the server
	function fetchMessages() {
		fetch("/getMessages")
			.then((response) => {
				if (!response.ok) {
					throw new Error("Failed to fetch messages");
				}
				return response.json();
			})
			.then((messages) => {
				userMessages = messages;
				userMessages.JACK === undefined
					? (userMessages = { OLIVER: messages.OLIVER, JACK: [] })
					: userMessages.OLIVER === undefined &&
					  (userMessages = { JACK: messages.JACK, OLIVER: [] });

				displayMessages("JACK");
			})
			.catch((error) => console.error("Error fetching messages:", error));
	}

	// Function to display messages for the selected user
	function displayMessages(userName) {
		headerName.innerText = userName;
		messagesChat.innerHTML = "";
		userMessages[userName].forEach(function (messageData) {
			appendMessage(messageData);
		});
	}

	// Function to append a message to the chat area
	function appendMessage(messageData) {
		const newMessage = document.createElement("div");
		console.log({ messageData });
		newMessage.classList.add("message", "text-only");
		newMessage.innerHTML = `
           ${messageData.sender !== "Bot" ? '<div class="response">' : ""}
        <div class="text">${messageData}</div>
    ${messageData.sender !== "Bot" ? "</div>" : ""}
        `;
		messagesChat.appendChild(newMessage);
	}

	// Function to send a message to the server
	function sendMessage() {
		const messageText = writeMessageInput.value.trim();
		if (messageText !== "") {
			const activeUser = headerName.innerText;
			const urlParams = new URLSearchParams(window.location.search);
			const isBot =
				urlParams.has("msg") && urlParams.get("msg") === messageText;

			const messageData = {
				message: messageText,
				sender: isBot ? "Bot" : activeUser, // Set the sender as "Bot"
			};
			userMessages[activeUser].push(messageData);
			appendMessage(messageText);
			writeMessageInput.value = "";
			scrollToBottom();
			console.log({ activeUser });
			fetch("/send_message", {
				method: "POST",
				headers: {
					"Content-Type": "application/x-www-form-urlencoded",
				},
				body: "data="+messageText
			})
				.then((response) => {
					if (!response.ok) {
						throw new Error("Network response was not ok");
					}
					console.log("Message sent successfully");
				})
				.catch((error) => {
					console.error("Error sending message:", error);
					// Handle error (e.g., display error message to the user)
				});
		}
	}

	// Event listeners
	discussions.forEach(function (discussion) {
		discussion.addEventListener("click", function () {
			const userName = this.dataset.name;
			console.log({ userName });
			displayMessages(userName.toUpperCase());
		});
	});

	const sendButton = document.querySelector(".send");
	sendButton.addEventListener("click", sendMessage);
	writeMessageInput.addEventListener("keydown", function (event) {
		if (event.key === "Enter") {
			event.preventDefault();
			sendMessage();
		}
	});

	// Initial actions
	fetchMessages();
});

// Function to scroll to the bottom of the messages chat
function scrollToBottom() {
	const messagesChat = document.getElementById("messages-chat");
	messagesChat.scrollTop = messagesChat.scrollHeight;
}
```

</details>

Repeating directory enumeration with HTTPS found `/access`, `/login`, `/messages`, `/ping`, `/save`, and `/static`.

```text
┌──(kali㉿kali)-[~/Desktop/thm/el-bandito]
└─$ dirsearch -u https://10.49.145.153:80
/usr/lib/python3/dist-packages/dirsearch/dirsearch.py:23: DeprecationWarning: pkg_resources is deprecated as an API. See https://setuptools.pypa.io/en/latest/pkg_resources.html
  from pkg_resources import DistributionNotFound, VersionConflict

  _|. _ _  _  _  _ _|_    v0.4.3
 (_||| _) (/_(_|| (_| )

Extensions: php, aspx, jsp, html, js | HTTP method: GET | Threads: 25 | Wordlist size: 11460

Output File: /home/kali/Desktop/thm/el-bandito/reports/https_10.49.145.153_80/_26-11-25_11-23-05.txt

Target: https://10.49.145.153:80/

[11:23:05] Starting:
[11:23:09] 200 -    5KB - /access
[11:23:23] 405 -  153B  - /login
[11:23:23] 302 -  189B  - /logout  ->  /
[11:23:24] 302 -  189B  - /messages  ->  /
[11:23:27] 200 -    4B  - /ping
[11:23:29] 405 -  153B  - /save
[11:23:31] 301 -  169B  - /static  ->  http://10.49.145.153/static/
[11:23:31] 404 -  555B  - /static.html
[11:23:31] 404 -  555B  - /static.jsp
[11:23:31] 404 -  555B  - /static.php
[11:23:31] 404 -  555B  - /static.aspx
[11:23:31] 404 -  555B  - /static/api/swagger.json
[11:23:31] 404 -  555B  - /static.js
[11:23:31] 404 -  555B  - /static..
[11:23:31] 404 -  555B  - /static/api/swagger.yaml
[11:23:31] 404 -  555B  - /static/dump.sql

Task Completed
```

The `/access` page had a login form. At this stage, I did not have the credentials needed to use it.

![Access-page login form and captured HTTP/2 request](<../../assets/writeups/thm-el-bandito/Pasted image 20261125225101.png>)

The `/ping` endpoint returned `pong`.

![Successful ping request on the HTTPS service](<../../assets/writeups/thm-el-bandito/Pasted image 20261125230819.png>)

## 3. Investigating the WebSocket endpoint

### The initial /ws requests failed

The Burn Token page's JavaScript constructed a WebSocket connection to `/ws`, selecting `ws://` or `wss://` according to the page protocol. Its application messages used JSON fields named `action`, `address`, and `amount`, and incoming responses were handled through `onmessage`.

I initially tried to visit `/ws` directly on port 8080, but it returned 404.

![Manual ws request returning a Whitelabel 404 error](<../../assets/writeups/thm-el-bandito/Pasted image 20261125231621.png>)

I went back to the Burn Token page and captured the browser-generated upgrade request in Burp. Although it contained WebSocket upgrade headers, it also received HTTP 404 rather than `101 Switching Protocols`. The response exposed `X-Application-Context: application:8081`.

![Captured WebSocket handshake returning 404 and revealing the backend application context](<../../assets/writeups/thm-el-bandito/Pasted image 20261125233711.png>)

### Checking the referenced scripts and browser traffic

The page referenced `/app.js` and `/jquery-1.10.2.min.js`. I first tried to retrieve `/app.js` from the HTTPS service on port 80:

```bash
curl -k https://10.49.145.153:80/app.js
```

That returned 404.

![Curl request for app.js on the HTTPS service returning 404](<../../assets/writeups/thm-el-bandito/Pasted image 20261126000134.png>)

Checking the Network tab showed that `/burn.html` actually requested `/app.js` from port 8080, where it also returned 404. The browser also showed a `ws` entry for `ws://10.49.170.136:8080/ws`, with `Connection: Upgrade`, `Upgrade: websocket`, `Sec-WebSocket-Version: 13`, and a WebSocket key.

However, the browser only showed provisional request headers, no response headers, and no `101` response. The Messages tab contained no outgoing `burn` action or incoming response. I had identified how the page tried to establish the connection, but had not established a working WebSocket session through that route.

### Directory enumeration on port 8080

I also ran `dirsearch` against the Bandit-Coin application.

![Directory-enumeration command for port 8080](<../../assets/writeups/thm-el-bandito/Pasted image 20261125222926.png>)

The output included `/assets`, `/configprops`, `/health`, `/info`, `/heapdump`, `/mappings`, and `/swagger-ui.html`. Several other endpoints, including `/trace`, returned 403 in the normal enumeration.

![First group of enumeration results on port 8080](<../../assets/writeups/thm-el-bandito/Pasted image 20261125223020.png>)

![Additional enumeration results, including the forbidden trace endpoint](<../../assets/writeups/thm-el-bandito/Pasted image 20261125224313.png>)

## 4. SSRF through /isOnline

### Discovering the URL parameter

I returned to `/services.html` and watched its requests in Burp. The page checked service availability through `/isOnline`, passing the destination in a `url` query parameter.

The check for the public hostname returned HTTP 200, while the WebSocket hostname returned HTTP 500.

![Burp history showing different isOnline results for the two services](<../../assets/writeups/thm-el-bandito/Pasted image 20261126004659.png>)

The failed request showed the parameter directly:

```http
GET /isOnline?url=http://bandito.websocket.thm HTTP/1.1
```

![Raw isOnline request containing a user-controlled URL](<../../assets/writeups/thm-el-bandito/Pasted image 20261126005259.png>)

### Comparing destinations

I sent the request to Repeater and tried several destinations:

| Supplied URL | Result recorded |
| --- | --- |
| `http://example.com` | HTTP 500; `java.net.ConnectException` exposed the resolved IPv6 address and port 80 |
| `http://bandito.public.thm` | HTTP 200 with an empty body |
| `http://bandito.websocket.thm` | HTTP 500 |
| `http://127.0.0.1` | HTTP 500; connection to localhost port 80 failed |
| `http://127.0.0.1:8080` | HTTP 500; connection to localhost port 8080 failed |
| `http://bandito.websocket.thm:8080` | HTTP 500; `java.net.UnknownHostException` |

The external-domain error showed that the backend was attempting to connect to the supplied URL.

![Example.com request exposing a server-side connection error](<../../assets/writeups/thm-el-bandito/Pasted image 20261126010033.png>)

The public service gave a different result: HTTP 200 with no response body.

![Successful public-service availability check](<../../assets/writeups/thm-el-bandito/Pasted image 20261126010849.png>)

The localhost attempts also produced connection errors, so those specific ports did not give me a working destination.

![Connection failure for localhost port 80](<../../assets/writeups/thm-el-bandito/Pasted image 20261126012413.png>)

![Connection failure for localhost port 8080](<../../assets/writeups/thm-el-bandito/Pasted image 20261126012512.png>)

Adding port 8080 to the WebSocket hostname produced a hostname-resolution error instead.

![UnknownHostException for the WebSocket hostname](<../../assets/writeups/thm-el-bandito/Pasted image 20261126012651.png>)

## 5. Upgrade response and the first smuggling stage

### A local server returning HTTP 101

I created a small Python HTTP server on port 8000. Its handler returned `101 Switching Protocols` with `Upgrade: websocket` and `Connection: Upgrade`.

```python
from http.server import BaseHTTPRequestHandler, HTTPServer

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(101, "Switching Protocols")
        self.send_header("Upgrade", "websocket")
        self.send_header("Connection", "Upgrade")
        self.end_headers()

server = HTTPServer(("0.0.0.0", 8000), Handler)
print("Listening on port 8000...")
server.serve_forever()
```

This was an upgrade-response test server, not a complete WebSocket implementation. I tested it locally with `curl -i http://127.0.0.1:8000/`, then pointed `/isOnline` at `http://192.168.167.100:8000/`.

Burp received HTTP 101 with `Connection: upgrade`.

![isOnline relaying the local server's HTTP 101 response](<../../assets/writeups/thm-el-bandito/Pasted image 20261126013748.png>)

The Python server recorded a request from the target, confirming that `/isOnline` could reach my listener and relay the upgrade response.

![Local Python server recording the target's request and HTTP 101 response](<../../assets/writeups/thm-el-bandito/Pasted image 20261126013813.png>)

### Appending a request for /trace

I kept `/isOnline` pointed at the local server, changed `Sec-WebSocket-Version` to `777`, and appended a second HTTP request for `/trace`. I also made sure the request ended with the required blank line, using CRLF line endings.

The successful capture used `Host: elbandito.thm:8080` for the outer request and `Host: elbandito.thm` for the appended request. Those host values are preserved in the screenshot.

The relevant parts of the captured request were:

```http
GET /isOnline?url=http://192.168.167.100:8000 HTTP/1.1
Host: elbandito.thm:8080
Sec-WebSocket-Version: 777
Connection: keep-alive, Upgrade
Upgrade: websocket

GET /trace HTTP/1.1
Host: elbandito.thm

```

This excerpt omits the other headers; the screenshot contains the full recorded request, including its WebSocket key.

I received two responses on the connection: first `101 Switching Protocols`, then HTTP 200 with JSON from `/trace`, which had returned 403 during normal enumeration.

![Appended trace request producing an HTTP 101 response followed by HTTP 200](<../../assets/writeups/thm-el-bandito/Pasted image 20261126024343.png>)

### Retrieving admin credentials

I changed the appended request from `/trace` to `/admin-creds` and reused the same approach. The backend returned HTTP 200 containing an admin username and password.

```text
username: [REDACTED]
password: [REDACTED]
```

![Admin credential response with both recovered values redacted](<../../assets/writeups/thm-el-bandito/Pasted image 20261126024757.png>)

### Retrieving the first flag

Next, I changed the appended request to `/admin-flag`. It returned HTTP 200 and the first flag.

![Admin flag endpoint reached through the appended request, with the flag redacted](<../../assets/writeups/thm-el-bandito/Pasted image 20261126025002.png>)

## 6. Returning to the chat application

### Logging in with the recovered credentials

I used the credentials from `/admin-creds` on the HTTPS service's `/access` login form. This took me to `/messages`, with conversations for Jack and Oliver.

![Authenticated chat application with Jack and Oliver conversations](<../../assets/writeups/thm-el-bandito/Pasted image 20261126044041.png>)

I sent `hello` in the Jack conversation and captured the submission. The request was an HTTP/2 `POST /send_message` with an `application/x-www-form-urlencoded` body of `data=hello`, and `Content-Length: 10`.

![Normal HTTP/2 chat message request, with the session cookie redacted](<../../assets/writeups/thm-el-bandito/Pasted image 20261126044116.png>)

### Testing HTTP/1.1 support

I changed Repeater's protocol from HTTP/2 to HTTP/1.1 and replayed the message. The server returned HTTP 200 and confirmed that the message had been received and stored.

That showed that the endpoint accepted requests through both protocols.

![Successful HTTP/1.1 chat submission, with the session cookie redacted](<../../assets/writeups/thm-el-bandito/Pasted image 20261126044435.png>)

## 7. H2.CL testing

### A zero-length header with a nonempty body

I then sent an HTTP/2 request with `Content-Length: 0`, while the actual body contained the five-byte marker `VALAK`.

The first request returned HTTP/2 200.

![First zero-content-length probe returning HTTP 200, with the session cookie redacted](<../../assets/writeups/thm-el-bandito/Pasted image 20261126045431.png>)

Repeating the request produced HTTP/2 405 Method Not Allowed.

![Repeated probe returning HTTP 405, with the session cookie redacted](<../../assets/writeups/thm-el-bandito/Pasted image 20261126045450.png>)

The unexpected response change suggested that leftover body bytes were interfering with parsing of a later request. I treated it as evidence to continue testing, rather than as the final proof of a successful capture.

### Queuing an incomplete chat request

The next capture used an outer `POST /` over HTTP/2, declaring `Content-Length: 0`. Its body contained a second request, `POST /send_message HTTP/1.1`, with `Content-Length: 730` and a body beginning with `data=`.

The key lines, represented as they appeared in Repeater, were:

```http
POST / HTTP/2
Host: 10.49.170.136:80
Cookie: session=<SESSION_REDACTED>
Content-Length: 0

POST /send_message HTTP/1.1
Host: 10.49.170.136:80
Cookie: session=<SESSION_REDACTED>
Content-Length: 730
Content-Type: application/x-www-form-urlencoded

data=
```

The screenshots contain the other headers. The length `730` is the value from my recorded attempt, not a universal value. Cookie redactions change the displayed bytes; this excerpt should not be treated as an exact wire capture.

The declared length of the nested request was larger than the supplied `data=` body, leaving it incomplete. My goal was for the bot's subsequent request to be consumed as part of that message.

The first recorded response was HTTP/2 200 with the normal homepage content.

![Incomplete nested chat request and initial HTTP 200 response, with both session-cookie occurrences redacted](<../../assets/writeups/thm-el-bandito/Pasted image 20261126052011.png>)

### Handling a temporary 503

During repeated attempts, the server returned **503 Backend fetch failed** from Varnish, with `Retry-After: 5`.

![Varnish backend-fetch failure, with both session-cookie occurrences redacted](<../../assets/writeups/thm-el-bandito/Pasted image 20261126052030.png>)

I waited for the indicated five seconds and resent the same incomplete request. It returned HTTP/2 200 again. I then allowed approximately two minutes for the bot to make its request.

## 8. Retrieving the second flag

Using the authenticated browser session, I opened `/getMessages`. The `JACK` array now contained captured HTTP requests, including repeated HeadlessChrome requests for `/access` on `bandito.public.thm`.

Those captured headers contained a `Cookie` header with `flag=`. This was the second flag.

![Chat messages containing captured bot requests, with session cookies and every visible flag-cookie value redacted](<../../assets/writeups/thm-el-bandito/Pasted image 20261126052249.png>)

The captured bot request was the useful result of the second stage: its headers had become part of the stored chat message, rather than being processed only as a separate request.

## Conclusion

The first part of my solve combined the `/isOnline` SSRF with an upgrade response and an appended backend request. That gave me access to `/admin-creds` and `/admin-flag`.

The recovered credentials then opened the chat application. By testing the HTTP/2 content-length mismatch and queuing an incomplete HTTP/1.1 message submission, I reached a state where the bot's request headers appeared in `/getMessages`. The final flag was in the bot's cookie.

I kept the failed WebSocket handshakes, unreachable SSRF destinations, and temporary backend errors in the walkthrough because they show how I reached the working requests. The route to the flags stayed within the web applications; I did not use SSH or the printing service to finish the machine.
