import { getCollection } from 'astro:content';

// Adapt the existing collection to Nayuta's presentation fields.
export async function getPosts(collection: 'ctf' | 'blog' = 'ctf') {
  const entries = await getCollection(collection);
  return entries
    .filter(entry => !('draft' in entry.data && entry.data.draft))
    .map(entry => ({
      ...entry,
      id: entry.slug,
      href: `/${collection}/${entry.slug}`,
      data: {
        ...entry.data,
        series: 'series' in entry.data ? entry.data.series : undefined,
        scene: 'scene' in entry.data ? entry.data.scene : undefined,
        order: 'order' in entry.data ? entry.data.order : undefined,
        ctf: 'ctf' in entry.data ? entry.data.ctf : undefined,
        category: 'category' in entry.data ? entry.data.category : undefined,
        publishDate: entry.data.date ?? '',
        tags: entry.data.tags ?? [],
        draft: false,
      },
    }));
}

export async function webInternals() {
  return (await getPosts('blog'))
    .filter(post => post.data.series === 'web-internals')
    .sort((a, b) => (a.data.order ?? 0) - (b.data.order ?? 0));
}
