---
title: "The Journey of a Web Request"
date: "2026-12-20"
series: web-internals
scene: request
order: 3
description: "Two readers open the same URL. Only one request reaches the application. Where did the other page come from?"
tags: [HTTP, Caching, CDN]
---

I open a link to a post. The browser sends a GET, and a page comes back. I'd like to be able to account for everything between those two events.

We've drawn the components and looked inside the backend. Now I'll put them in time order, following one successful request all the way back to the screen.

Then I'll change one detail. I move that same article back to drafts. Can a new reader still receive the published page?

I'll use the database-backed blog from the first two articles. The timeline is hypothetical, and the [HTTP/1.1 messages](https://www.rfc-editor.org/rfc/rfc9112.html#section-2.1) are excerpts. I've left out fields unrelated to caching. This isn't a traffic capture from my site.

## 10:00 — Someone has to be first

The first reader opens a link to the article. For this example, there's no local copy, no [service worker](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API) handling the navigation and no open connection to the site.

The browser needs an address for the hostname. [DNS](https://developer.mozilla.org/en-US/docs/Glossary/DNS) resolution gives it an address for our CDN. Let's say the browser opens a [TCP](https://developer.mozilla.org/en-US/docs/Glossary/TCP) connection to the edge and negotiates [TLS](https://developer.mozilla.org/en-US/docs/Glossary/TLS). I'm showing the HTTP/1.1 message before encryption. Other setups can use different transports. [HTTP/3](https://www.rfc-editor.org/rfc/rfc9114.html#section-2), for example, runs over QUIC.

```http
GET /posts/web-internals HTTP/1.1
Host: blog.example
Accept: text/html
```

Look at what's missing. There’s no database name, no controller name and no instruction to run a query. The browser has asked for a representation of a resource. How much work that takes depends on who's able to answer.

### At the edge

Our [shared cache](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Caching) looks for a stored response it can reuse. For this plain public page, assume we serve everyone the same HTML and there's only one representation to choose from. The cache has no entry for it yet. That's a miss.

The edge opens or reuses a separate connection to the origin. Our reverse proxy forwards the request to one application instance. In this example, the browser sees its own connection to the edge. The response doesn't tell it which application instance handled the request.

### Inside the application

The router matches `GET /posts/:slug`. The middleware for our public routes attaches a request ID for logging. The handler pulls out `web-internals` and calls `findPublishedPost`.

There are checks hidden in those few sentences. The application validates the slug before passing it into the lookup. This public route doesn't require an editor session. Its publishing rule is that the matching post must currently be published. A preview route would have different access requirements.

That call is where the two conditions from the previous article matter. The slug matches, and the post is published. The database returns the title and body. The application puts them into an HTML template, sets the response headers and sends the result back through the proxy to the edge.

The database call uses an existing connection or obtains one from a [connection pool](https://node-postgres.com/features/pooling). It sends the parameterized query and receives a result. The browser doesn't speak SQL to our database. The app uses its own configured database identity to do that work.

Here's the complete trip I'm following. Use the steps to switch between the request, the backend's work and the response. These stages explain our chosen design. Middleware order and component placement can vary between applications.

<web-scene id="interactive" data-scene="request">

```text
Browser → Edge → Proxy → App
                         ├─ Match route and validate slug
                         ├─ Apply publication rule
                         ├─ Query database
                         └─ Render HTML and set headers
Browser ← Edge ← Proxy ← App
```

</web-scene>

## Building the answer

The row isn't the page yet. The template engine combines our layout with the title and body. It escapes untrusted values in their appropriate contexts and produces HTML. An API handler could serialize a selected set of fields as JSON instead. For this navigation, we're returning a document.

Our app chooses a status code and response headers before sending the body. The reverse proxy forwards the response to the edge, which passes it back to the browser. Those intermediaries can manage connections and alter some headers. They don't have to be transparent byte-for-byte copies of the application’s connection.

Here's the part of the response I'd keep in my notes.

```http
HTTP/1.1 200 OK
Content-Type: text/html; charset=utf-8
Cache-Control: public, max-age=0, s-maxage=300
ETag: "article-v1"
```

A blank line separates the headers from the HTML body. The edge stores a copy and returns the page to the browser.

## The response has arrived. Is the page finished?

The browser can start processing the HTML as it arrives. It builds the DOM and discovers other resources, including stylesheets, scripts and images. Those can trigger more requests, each with its own cache behaviour. Receiving the HTML doesn't mean every image has loaded.

CSS affects style and layout. The browser [paints the resulting content and composites layers for display](https://developer.mozilla.org/en-US/docs/Web/Performance/Guides/How_browsers_work). Scripts can change the document or request more data. A server-rendered article can already be readable while an interactive feature is still loading.

That's as far into rendering as I need to go here. We'll open that part of the browser properly in *From HTML to Pixels*. For now, I want to keep the difference between “the server finished responding” and “the reader can use the page” in my notes.

## Where can the journey stop early?

Change the slug to one our application rejects. The handler can return a 400 without asking the database for a post. Use a valid slug for a draft and the public query finds no eligible row, so our handler returns 404. If the database is unavailable, error handling can produce a server failure instead.

Those are still responses, with their own statuses and bodies. If DNS resolution or connection establishment fails, the browser may have no HTTP response at all. I'd check which stage failed before calling the whole thing a backend error.

Now we have a complete successful journey and a few places it can end sooner. Let's go back to the copy the edge saved at 10:00. The headers we chose let it take a shortcut on the next visit.

## Why did I give one page two lifetimes?

Look at the two numbers in `Cache-Control`. Both are in seconds.

- **[max-age=0](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cache-Control)** lets the browser store a copy, but that copy is stale immediately.
- **s-maxage=300** gives a shared cache, such as our CDN, a freshness lifetime of 300 seconds. It takes precedence over `max-age` there.

I'm assuming the CDN is configured in this example to cache public HTML and honour these directives. [CDN defaults vary](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/). Let's also assume the response starts with an age close to zero.

One distinction matters here. [Freshness and retention are different](https://developers.cloudflare.com/cache/concepts/retention-vs-freshness/). The edge can evict a copy early or keep it after it becomes stale. The five minutes tell us how long it can treat that copy as fresh.

## 10:01 — I change the post

I mark the post as a draft using a separate editor URL. The change commits to the database. A fresh lookup through our public handler would now find no published row.

What did we tell the edge?

Nothing about the public URL. The editor saves to a different URL, and our app doesn't ask the CDN to purge the public page. [HTTP cache invalidation](https://www.rfc-editor.org/rfc/rfc9111.html#section-4.4) doesn't automatically connect those two URLs just because they refer to the same database row.

## 10:02 — A second reader opens the same link

Here's how I'd compare the two journeys.

<web-scene id="cache-timeline" data-scene="cache">

```text
10:00   Browser → Edge → Proxy → Application → Database
        Browser ← Edge ← Proxy ← Application ← Database

10:02   Browser → Edge
        Browser ← Edge
```

</web-scene>

The second reader’s browser sends an ordinary GET with no special cache directives. Assume it reaches the same shared cache and the matching copy is still there. At roughly 120 seconds old, it's fresh. The edge can return `200 OK` with the old HTML. The application sees no request for this document, though it might still receive requests for images or scripts.

The reader's browser cache was empty. **The copy belonged to the edge.**

This is why I'd be careful with the advice to just clear your browser cache. It matters which cache we're talking about.

## 10:06 — What happens to the old copy?

At 10:06, another request for the page arrives. Assume the cache still has the original copy and nobody has revalidated it in the meantime. It's now stale. Under `s-maxage`, the cache must validate it before reuse. In our example, it sends the stored [ETag](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/ETag) in an [`If-None-Match` header](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/If-None-Match).

```http
GET /posts/web-internals HTTP/1.1
Host: blog.example
If-None-Match: "article-v1"
```

If the article were still public and unchanged, the origin could send a [`304 Not Modified`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/304). That would let the edge reuse the stored body without fetching it again.

But we took the post down. The origin [checks whether it can serve the article before evaluating the condition](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.2.1). Our public handler finds no published row, so the origin returns `404 Not Found`. The edge passes that response back to the reader. The old ETag doesn't override the visibility check.

## What I'd change before shipping this

Five minutes might be fine for fixing a spelling mistake. It's a long wait if I accidentally include something private in a screenshot.

I'd keep previews out of shared caches, invalidate the affected public URLs when taking a post down, and check whether the screenshots have their own public URLs. Purging the article's HTML doesn't remove a separately cached image. And nothing I do at the origin can recall a file somebody already saved.

The next time I write “the server returned a 200” in my notes, I want to add one more line underneath it.

*Which server answered, and how old was its answer?*

### Further reading

- Stuttard and Pinto, *The Web Application Hacker’s Handbook*, on HTTP messages and server-side functionality.
- [Node.js — Anatomy of an HTTP Transaction](https://nodejs.org/en/learn/http/anatomy-of-an-http-transaction), on request handling and response construction.
- [MDN — How the web works](https://developer.mozilla.org/en-US/docs/Learn_web_development/Getting_started/Web_standards/How_the_web_works) and [HTTP caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Caching).
- [RFC 9111 — Shared cache lifetime](https://www.rfc-editor.org/rfc/rfc9111.html#section-5.2.2.10) and [validation](https://www.rfc-editor.org/rfc/rfc9111.html#section-4.3).
