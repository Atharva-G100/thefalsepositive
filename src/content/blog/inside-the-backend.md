---
title: "Inside the Backend"
date: "2026-12-20"
series: web-internals
scene: backend
order: 2
description: "A draft disappears from the homepage. Can you still read it? I follow the publishing rule through the backend."
tags: [Backend, Authorization, SQL]
---

If I remove a writeup from the list on my site, can you still read it?

Yes, if the site still serves the page publicly and you have the link. Now imagine I move the blog to a database. I switch a post back to draft status and refresh the homepage. The post disappears from the list. Does the link still work?

This time, I'd want to see the code for the **individual post**.

First, I want to be clear about what I'm calling the backend.

## Where does backend code run?

The backend is the part of this application that runs outside the reader's browser and handles its server-side work. It interprets requests, applies publishing rules, reads or changes stored data and prepares responses. A web server delivering a file and an application deciding whether to show a draft can both participate in that work.

For our example, I'll run the application in [Node.js](https://nodejs.org/en/learn/getting-started/introduction-to-nodejs), using Express to organise its HTTP handlers. Node supplies the runtime that executes the JavaScript. Express supplies routing and middleware. PostgreSQL supplies persistent storage.

Those are three different jobs. Putting a file called `posts.js` on the server doesn't make it an endpoint. The running application needs to register a route and listen for requests.

```js
app.get('/posts/:slug', showPost)
```

That registration tells Express which handler to use for a matching GET. It assumes we've already created the app and defined the handler. Starting the listener is a separate step.

I also have to distinguish process memory from persistent data. A variable holding a post can disappear when the process restarts. Another app instance has its own memory. If both instances need to agree about publication status, they need access to a shared source of truth, which in this example is PostgreSQL.

## What work belongs here?

Reading a post is one job. Publishing one introduces several more.

The editor submits a title and body. The backend needs to parse the body, identify the editor, check their permissions, validate the submitted values and apply the publishing policy. Then it can write a change to the database. If that change requires a search update, it also needs a reliable way to arrange that work.

It might call another service as part of a feature, such as a notification provider. That call has its own response time and failure modes. I'd decide whether the reader must wait for it or whether a worker can handle it later. Making a call asynchronous in JavaScript doesn't by itself turn it into a durable background job.

For the rest of this article, I'm narrowing that list down to one rule I can follow through the code. Which posts may a public reader see?

## Two queries, two different answers

I'm going to use the database-backed version of the blog I sketched in [the first article](/blog/anatomy-of-a-modern-web-application). The code below is a small example of how I might build it. My actual blog generates its writeup pages with Astro.

I'll use PostgreSQL for the examples. Each post has a [unique](https://www.postgresql.org/docs/current/ddl-constraints.html#DDL-CONSTRAINTS-UNIQUE-CONSTRAINTS) slug, the short name in its URL. For now, assume the application’s database role can read both drafts and published posts.

Here's how the homepage gets its list of posts.

```sql
SELECT title, slug
FROM posts
WHERE status = 'published'
ORDER BY published_at DESC
```

Here's how the individual article page gets its content.

```sql
SELECT title, body
FROM posts
WHERE slug = $1
```

Take a second and look at what each query promises.

The first query returns the titles and slugs of published posts. The second returns the title and body of a matching post, regardless of its status. Switching a post back to a draft removes it from the first result but leaves it accessible through the second query.

I'd probably have missed that distinction if my notes just said “the backend fetches posts from the database”.

## Opening up the application box

When I see a backend project with directories called routes, controllers, services and repositories, I find it easier to start with a URL than to go through the folders alphabetically.

Take `/posts/web-internals`. Which piece of code knows that the last part is the name of a post? Which piece knows that a draft shouldn't be public? Which piece knows how the database stores a draft?

Here's how I'd split those jobs in a small application.

<web-scene id="interactive" data-scene="backend">

```text
GET /posts/:slug
       │
       ├─ Router         Which handler owns this URL?
       ├─ Middleware     What context or checks do these routes share?
       ├─ Handler        What input came in and what do I send back?
       ├─ Service        Which article can I show here?
       └─ Repository     How do I fetch that article?
```

</web-scene>

These names vary across frameworks. A handler might be a method on a controller. A small app might do the last three jobs in one function. I care about being able to point to the rule even if the whole thing fits in one file.

### The bit of the URL that becomes input

The [router](https://expressjs.com/en/guide/routing.html) matches the path against a pattern and makes `web-internals` available as a parameter. I didn't fill in a form, but I've already supplied input to the application.

I like the way *The Web Application Hacker’s Handbook* describes these as *entry points for user input*. That phrase makes me look beyond text boxes. Pieces of a URL, [query parameters](https://developer.mozilla.org/en-US/docs/Learn_web_development/Howto/Web_mechanics/What_is_a_URL), cookies and HTTP headers can all influence server-side functionality.

For this example, I might allow only lowercase letters, digits and hyphens in a slug. A draft called `web-internals` passes that check just as easily as a published article does. [Input validation](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html) answers a question about the format of the slug. We still have to decide whether the post belongs on the public site.

### Where I'd put that rule

I'd give the public handler a narrower function to call. Here's the handler in [Express](https://expressjs.com/en/api.html), assuming we've already validated the slug and configured the article template.

```js
async function showPost(request, response) {
  const post = await findPublishedPost(request.params.slug)
  if (!post) return response.sendStatus(404)
  return response.render('article', { post })
}
```

The name tells me what the function promises. Here's where it keeps that promise. The [repository](https://martinfowler.com/eaaCatalog/repository.html) passes the slug separately as a [query parameter](https://node-postgres.com/features/queries), represented by `$1` in the SQL.

```sql
SELECT title, body
FROM posts
WHERE slug = $1 AND status = 'published'
```

The parameter keeps the slug separate from the SQL. It's the extra condition, `status = 'published'`, that keeps drafts out of this result. I wouldn't add another file just to call this function. If we introduce scheduled releases, though, the same decision starts to involve a date, a publication state and a clock. At that point I'd want one definition of *published* shared by the list, individual article and search index.

That's what I mean by business logic here. It's the meaning we've given to a word on the site.

## What about the preview?

I still need to read a draft before I publish it. I'd give the editor a separate preview route. [Middleware](https://expressjs.com/en/guide/using-middleware.html) can validate the session and tell the handler which editor is signed in. The application then checks whether that editor has [permission to preview this particular post](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).

Why bother with the second check? Imagine I invite someone to help edit one series. I've given them access to that series. I've said nothing about the drafts for the next one.

Our app could use the same database role for both of us, even over separate connections. PostgreSQL’s [`current_user`](https://www.postgresql.org/docs/current/functions-info.html#FUNCTIONS-INFO-SESSION) would then identify that role, not the editor. We could enforce access in application code or use [row-level security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) with a trusted way to identify the editor. Either way, the question is the same. Can this editor preview this post?

## One rule, several places to remember it

There's still a loose end. I fixed the individual page, but the search worker from the first article has its own code for reading posts. What happens to a previously published article when I move it back to drafts?

If the worker only adds posts and never removes them, it can leave an old title and excerpt in search. The public handler can now return a 404 while search still shows the old excerpt. Even after an update, [some indexes take time to reflect a change](https://www.elastic.co/guide/en/elasticsearch/reference/current/near-real-time.html). I'd have the worker remove the entry and the search handler check current visibility before returning a title or snippet.

That's the part I'd underline in my notes. **Every place that exposes a post needs to respect the same visibility rule.** For this one, I'd check the list, the detail page, the preview and the search results.

## How does a database row become a response?

There's still an outward-facing job in our handler. `response.render('article', { post })` gives the template engine the data it needs to generate HTML. For an API route, I could instead select the public fields and use `response.json(...)` to serialize them as JSON.

I'd choose the fields deliberately. A database record might contain an internal editor note or an unpublished revision. Successfully fetching the row doesn't mean every column belongs in the response.

The response also needs a status and headers. A published article can produce `200 OK` and an HTML body. A missing public post produces the 404 in our example. The handler translates an application result into an HTTP result.

For HTML, there's another decision at that boundary. An untrusted title needs appropriate escaping when inserted into the page. A Markdown body that permits embedded HTML needs a considered rendering policy. Query parameters protect the SQL boundary. They don't automatically make the resulting HTML safe. [OWASP explains why output handling depends on where the value is inserted](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html).

## What if the lookup fails?

An empty result and a failed query are different outcomes. The first can mean there is no public article. The second can mean we couldn't find out because the database connection failed.

I'd let the application’s [error handler](https://expressjs.com/en/guide/error-handling.html) return a suitable failure response and record the details internally. An unexpected server error can produce a 500. A known temporary outage might warrant a 503. I wouldn't turn every failed query into a 404 or send a SQL error and stack trace to the reader.

That's the backend I now have in mind when I look at our handler. It's a running program that takes input, makes a decision using data and returns a representation of the result. The router and repository help organise that work. They don't make the policy correct on their own.

And there's one more place that can answer before any of that code runs. What if the edge already has a copy of the page?

### Further reading

- Stuttard and Pinto, *The Web Application Hacker’s Handbook*, on user-supplied input, server-side functionality and trust between tiers.
- [OWASP — Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html#validate-the-permissions-on-every-request).
- [MDN — Overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview).
