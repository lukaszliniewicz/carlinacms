import { defineCollection } from '@carlinacms/core/collections';
import type { EditableFieldCapabilities } from '@carlinacms/core/editable-surfaces';

const valueOnly: EditableFieldCapabilities = {
  value: true,
  visibility: false,
  order: false,
  count: false
};
const editorWritable = { read: 'public', write: 'editor' } as const;

/** News and notes, each at its own address, newest first. */
export const sitePosts = defineCollection({
  id: 'posts',
  moduleId: '__SITE_ID__',
  label: 'Posts',
  itemLabel: 'Post',
  labels: {
    pl: { label: 'Wpisy', itemLabel: 'Wpis' }
  },
  description: 'News and notes from the site, newest first.',
  title: 'title',
  ordering: 'newest',
  tags: true,
  route: {
    segment: 'posts',
    seo: { description: 'summary', image: 'cover' }
  },
  fields: [
    {
      path: 'title',
      kind: 'text',
      label: 'Title',
      labels: { pl: 'Tytuł' },
      required: true,
      maxLength: 120,
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable
    },
    {
      path: 'summary',
      kind: 'text',
      label: 'Summary',
      labels: { pl: 'Streszczenie' },
      description: 'One or two sentences for lists and search results.',
      descriptions: {
        pl: 'Jedno lub dwa zdania do list i wyników wyszukiwania.'
      },
      multiline: true,
      maxLength: 280,
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable
    },
    {
      path: 'cover',
      kind: 'media',
      label: 'Cover image',
      labels: { pl: 'Obraz okładki' },
      acceptedKinds: ['image'],
      requireAlt: true,
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable
    },
    {
      path: 'body',
      kind: 'rich-text',
      label: 'Text',
      labels: { pl: 'Treść' },
      required: true,
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable
    },
    {
      path: 'read-next',
      kind: 'reference',
      label: 'Read next',
      labels: { pl: 'Czytaj dalej' },
      description: 'A page or another post to suggest after this one.',
      descriptions: {
        pl: 'Strona lub inny wpis polecany po tym wpisie.'
      },
      targets: [{ type: 'page' }, { type: 'record', collection: 'posts' }],
      localization: 'shared',
      capabilities: valueOnly,
      permissions: editorWritable
    }
  ],
  agentGuidance:
    'Write the summary for someone scanning a list. Tags are short lowercase topics such as release or security.'
});

export const siteCollections = [sitePosts] as const;

/** The site's own words around the posts list, by language. */
const postsCopy = {
  en: {
    allPosts: 'All posts',
    tagged: 'Posts tagged',
    pages: 'More posts',
    readNext: 'Read next',
    empty: 'No posts yet.'
  },
  pl: {
    allPosts: 'Wszystkie wpisy',
    tagged: 'Wpisy oznaczone',
    pages: 'Więcej wpisów',
    readNext: 'Czytaj dalej',
    empty: 'Brak wpisów.'
  }
} as const;

export const sitePostsCopy = (locale: string) =>
  postsCopy[locale as keyof typeof postsCopy] ?? postsCopy.en;
