---
title: "Anatomy of a Modern Web Application"
date: "2026-12-20"
series: web-internals
scene: architecture
order: 1
description: "What fits inside the box we label “server”? I take apart my own blog and sketch what changes as the architecture grows."
tags: [Architecture, CDN, Caching]
---

If you handed me a pen and asked me to sketch a web application, I'd probably start here.

```text
Browser  ──────  Server  ──────  Database
```

Now ask me to point to the backend.

I'd point to the box in the middle. Ask me where the web server is, and I'd point to the same box. The application code? Same box again.

That's where I want to start this series. When I say *server*, I could mean a machine, a piece of software listening for [HTTP requests](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview), or the code that decides what I'm allowed to see. I want to pull that middle box apart.

## First, I'd actually rub out the database

Take the page you're reading. I write these articles in [Markdown](https://www.markdownguide.org/getting-started/). When I build the site, [Astro](https://docs.astro.build/en/concepts/why-astro/) reads the content and generates HTML. On the live site, the [HTML is ready before you ask for it](https://docs.astro.build/en/guides/on-demand-rendering/).

So where's the database in my diagram? For the article itself, I don't need one. And where's Astro? It ran when I built the site.

```text
When I publish     Markdown + template  →  Astro  →  HTML
When you read      Your browser         ↔  Hosting edge
```

That second line leaves out something interesting. Open the [News page](/news) on this same site, and the JavaScript in your browser asks a separate service for feed data. I can leave the site untouched for a week and the headlines can still change.

Two pages on the same domain give me different answers to the same question. Where does the content come from?

This is why I like to start with **where the code runs and when it runs**. The labels *frontend* and *backend* only get me so far.

Before I add another server, I want to look at what's already running on my laptop.

## The browser is part of the application too

The browser parses the HTML, applies CSS and draws the page. JavaScript can respond to clicks, change the document and request more data without replacing the whole page.

On my blog, opening the music controls runs code in your browser. Reading the article doesn't need that code to run on a server. Fetching the headlines involves a network request. Those features share a page, but they have different dependencies.

Suppose I switch to a blog that fetches its posts from a database. The server could return an article as HTML, or it could provide an [API](https://developer.mozilla.org/en-US/docs/Glossary/API) that returns its title and body as JSON. JavaScript in the browser could then build the article view from that data.

```text
Server renders   Application → HTML → Browser
Browser renders  Application → JSON → JavaScript → Page
```

Many sites combine both approaches. I can render the article on the server and let browser code fetch comments later. An API is a way for software to exchange information. It doesn't require its own machine or a separate codebase.

That distinction also tells me where I can enforce a rule. Hiding an unpublished title in browser JavaScript leaves the title in data already delivered to the reader. If the title is private, the server has to decide whether to send it.

## Giving the server some application code

That database-backed version would let me publish a new article without rebuilding the whole site. It needs a running application that can read the stored posts. I'll use that version for the rest of this article, so we're clear about what's on my site today and what I'm adding to the drawing.

```text
Browser  ──  Web server  ──  Application  ──  Database
```

Why have I drawn a web server and an application separately? Couldn't the application listen for HTTP requests itself?

It could. I'd separate the two in my notes because I want to keep track of two different kinds of decisions.

The application code needs something to execute it. For a JavaScript backend, that might be [Node.js](https://nodejs.org/en/learn/getting-started/introduction-to-nodejs). In another stack it might be Python running a web framework. That running program has memory, connections to dependencies and configuration such as where to find its database. This is the application process I've put behind the web server.

A web server such as [Nginx](https://nginx.org/en/docs/beginners_guide.html) can serve a stylesheet from disk. It can also forward requests for articles to another program. In that second role, it's acting as a **[reverse proxy](https://www.cloudflare.com/learning/cdn/glossary/reverse-proxy/)**. The application behind it knows what a post is, which revision is published and whether a draft should be visible.

Those two programs could be running on the same machine. If I run a second instance of the application, I can [configure Nginx to split traffic between the two](https://nginx.org/en/docs/http/load_balancing.html). That's [load balancing](https://www.cloudflare.com/learning/performance/what-is-load-balancing/). I've given the proxy another job without adding another box at the front.

## Which server is my browser talking to?

There's a line I usually draw straight from the browser to the web server. Let me put one more thing on it.

If I put a [CDN](https://www.cloudflare.com/learning/cdn/what-is-a-cdn/) in front of the blog, your browser may be talking to a nearby edge server. That edge can hold a cached copy of a public article. The **[origin](https://www.cloudflare.com/learning/cdn/glossary/origin-server/)** is where the CDN goes to get the content when it needs it. In this setup, that's our web server.

Here's what interests me about that extra box. The app can correctly restrict access to a draft, yet a reader might still see a previously published copy. If a [shared cache](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Caching) can answer a request on its own, the code behind it doesn't get to make a fresh decision for that response.

On my drawing, I'd mark the public article as eligible for shared caching and keep the draft preview out of that cache. A [web application firewall](https://www.cloudflare.com/learning/ddos/glossary/web-application-firewall-waf/) at the edge might filter incoming traffic, but I'd still leave the decision about who can read a given draft with the application. That's where the publishing rules live.

## Where does a post live?

My first instinct is to say “in the database”. Then I think about the 36 screenshots in my [El Bandito writeup](/ctf/tryhackme-el-bandito).

I'd probably keep the title, body, publication status and references to the images in the database. The actual image files could live in [object storage](https://aws.amazon.com/what-is/object-storage/). A cache might hold a rendered copy of the entire post. A search index might have just the title, tags and a few lines of text.

So if I fix a typo in the title, how many places now have the old title?

That question gives me a better picture of the data layer than listing the differences between SQL and NoSQL. I need to know which copy I edit, which copies I can throw away and rebuild, and how long readers might see an older one.

It also matters when I take something down. Removing a link from the navbar only changes how people find a page. If the host still serves the HTML publicly at the old URL, someone with a bookmark can still read it. That's a distinction worth remembering on a static blog like mine.

## The part I keep forgetting to draw

Who's updating that search index?

On a small blog, I could rebuild it alongside the HTML. On a site with several people publishing throughout the day, I might move that work into a separate process. The application records that a post changed. A worker picks up the job and updates the index. A [queue](https://aws.amazon.com/message-queue/) gives pending work somewhere to wait if the worker is busy.

In this design, the worker has no public URL. You won't see a request from your browser to it. It still needs permission to read the right posts and write to the index. If I only draw what I can see in [DevTools](https://developer.chrome.com/docs/devtools/network/overview), I miss a whole part of the application.

Here's my revised sketch. I've grouped the pieces by what they do. The lines show connections, not a sequence of requests.

<web-scene id="interactive" data-scene="architecture">

```text
Browser ── Edge / CDN ── Reverse proxy ── App
   │                                       ├── Database
   └── External feed service               ├── Object storage
                                           ├── Search index
                                           └── Queue
                                                 │
                                              Worker
                                                 │
                                           Search index
```

</web-scene>

The app reads from the same search index that the worker updates. The worker also needs a way to get the published content, either in the job itself or from a source it can read.

## How many machines have I drawn?

I haven't decided yet. These boxes describe responsibilities. A process is a running program, and a machine can run several processes. I could run the proxy, application and worker together. Moving the worker to a separate machine wouldn't change its job.

I could also keep the publishing, comments and search code together in one application. That's a monolith. Splitting those responsibilities into separately running services adds network calls and independent failure points. I don't need to do that just to make my diagram look more modern.

There's another way to run application code, too. A hosting platform can execute a request handler as a function and manage the underlying processes for me. [Serverless functions](https://www.cloudflare.com/learning/serverless/what-is-serverless/) still use servers. The change is in who provisions and manages the execution environment. I would still ask where their data lives and what happens when a dependency is unavailable.

The database, object store and external feed service also have their own boundaries. If the news provider is down, my local article HTML can still load. If our hypothetical app needs the database for every article view, a database outage affects that path much more directly.

For a smaller application I'd start with fewer components and add them for a reason. The useful architecture map tells me where the interface runs, where decisions happen, where data persists and which other systems each feature depends on.

## What I'd write beside the diagram

I keep coming back to what *The Web Application Hacker’s Handbook* calls **trust relationships between tiers**. I find it easier to understand if I take one line at a time.

- **Browser to application.** The browser can ask for a draft. Which component knows whether the reader can see it?
- **Edge to origin.** If the edge applies a restriction, does the origin accept traffic from anywhere else?
- **Worker to search index.** If the worker can read unpublished posts, what keeps those posts out of public search results?

Those are three different security decisions. Drawing everything inside one big box labelled *backend* made them very easy to miss.

I could put the proxy, app and worker on one machine tomorrow. I could split the app across several machines next week. The questions beside the lines would still be useful.

I've left one box almost untouched. I keep saying that the application decides who can read a draft. If I opened its source code, where would I actually find that decision?

### Further reading

- Dafydd Stuttard and Marcus Pinto, *The Web Application Hacker’s Handbook*, on web application technologies, mapping and tiered architectures.
- [MDN — How the web works](https://developer.mozilla.org/en-US/docs/Learn_web_development/Getting_started/Web_standards/How_the_web_works) and [Overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview#proxies).
- [OWASP — Map Application Architecture](https://owasp.org/www-project-web-security-testing-guide/v42/4-Web_Application_Security_Testing/01-Information_Gathering/10-Map_Application_Architecture).
