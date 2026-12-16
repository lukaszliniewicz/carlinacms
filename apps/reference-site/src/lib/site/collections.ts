import { defineCollection } from '@carlinacms/core/collections';
import type { EditableFieldCapabilities } from '@carlinacms/core/editable-surfaces';

const valueOnly: EditableFieldCapabilities = {
  value: true,
  visibility: false,
  order: false,
  count: false
};
const editorWritable = { read: 'public', write: 'editor' } as const;

/** Product news: dated, tagged, each at its own address. */
export const northstarPosts = defineCollection({
  id: 'posts',
  moduleId: 'northstar',
  label: 'Posts',
  itemLabel: 'Post',
  labels: {
    de: { label: 'Beiträge', itemLabel: 'Beitrag' },
    pl: { label: 'Wpisy', itemLabel: 'Wpis' }
  },
  description: 'Product news and release notes, newest first.',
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
      description: 'One or two sentences for lists and search results.',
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
      required: true,
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable
    },
    {
      path: 'read-next',
      kind: 'reference',
      label: 'Read next',
      description: 'A page or another post to suggest after this one.',
      targets: [{ type: 'page' }, { type: 'record', collection: 'posts' }],
      localization: 'shared',
      capabilities: valueOnly,
      permissions: editorWritable
    }
  ],
  agentGuidance:
    'Write the summary for someone scanning a list. Tags are short lowercase topics such as release or security.'
});

/** Questions and answers, in the order editors set. */
export const northstarFaqs = defineCollection({
  id: 'faqs',
  moduleId: 'northstar',
  label: 'Questions',
  itemLabel: 'Question',
  labels: {
    de: { label: 'Fragen', itemLabel: 'Frage' },
    pl: { label: 'Pytania', itemLabel: 'Pytanie' }
  },
  description: 'Frequently asked questions shown on the home page.',
  title: 'question',
  ordering: 'manual',
  fields: [
    {
      path: 'question',
      kind: 'text',
      label: 'Question',
      required: true,
      maxLength: 160,
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable
    },
    {
      path: 'answer',
      kind: 'text',
      label: 'Answer',
      required: true,
      multiline: true,
      maxLength: 800,
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable
    }
  ]
});

/** Customer quotes, in the order editors set. */
export const northstarTestimonials = defineCollection({
  id: 'testimonials',
  moduleId: 'northstar',
  label: 'Testimonials',
  itemLabel: 'Testimonial',
  labels: {
    de: { label: 'Stimmen', itemLabel: 'Stimme' },
    pl: { label: 'Opinie', itemLabel: 'Opinia' }
  },
  description: 'Quotes from customers shown on the home page.',
  title: 'name',
  ordering: 'manual',
  fields: [
    {
      path: 'name',
      kind: 'text',
      label: 'Name',
      required: true,
      maxLength: 80,
      localization: 'shared',
      capabilities: valueOnly,
      permissions: editorWritable
    },
    {
      path: 'role',
      kind: 'text',
      label: 'Role and organisation',
      maxLength: 120,
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable
    },
    {
      path: 'quote',
      kind: 'text',
      label: 'Quote',
      required: true,
      multiline: true,
      maxLength: 400,
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable
    },
    {
      path: 'photo',
      kind: 'media',
      label: 'Photo',
      acceptedKinds: ['image'],
      requireAlt: true,
      localization: 'shared',
      capabilities: valueOnly,
      permissions: editorWritable
    }
  ]
});

export const northstarCollections = [
  northstarPosts,
  northstarFaqs,
  northstarTestimonials
] as const;

/** The site's own words around the posts list, by language. */
const postsCopy = {
  en: {
    allPosts: 'All posts',
    tagged: 'Posts tagged',
    pages: 'More posts',
    readNext: 'Read next'
  },
  de: {
    allPosts: 'Alle Beiträge',
    tagged: 'Beiträge zum Thema',
    pages: 'Weitere Beiträge',
    readNext: 'Weiterlesen'
  }
} as const;

export const northstarPostsCopy = (locale: string) =>
  postsCopy[locale as keyof typeof postsCopy] ?? postsCopy.en;
