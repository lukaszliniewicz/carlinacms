import { defineDataBlock } from '@carlinacms/core/data-blocks';
import type { EditableFieldCapabilities } from '@carlinacms/core/editable-surfaces';

const valueOnly: EditableFieldCapabilities = {
  value: true,
  visibility: false,
  order: false,
  count: false
};
const editorWritable = { read: 'public', write: 'editor' } as const;

/**
 * A call to action editors can place anywhere in a page body. The site's
 * `CallToActionBlock` component renders it; editors fill in a form.
 */
export const northstarCallToActionBlock = defineDataBlock({
  id: 'northstar.call-to-action',
  moduleId: 'northstar',
  kind: 'call-to-action',
  schemaVersion: 1,
  label: 'Call to action',
  labels: {
    en: 'Call to action',
    de: 'Handlungsaufruf',
    pl: 'Wezwanie do działania'
  },
  description:
    'A short invitation with a heading, a sentence, an optional image and one link.',
  category: 'Feature',
  renderer: 'northstar.call-to-action',
  fields: [
    {
      path: 'heading',
      kind: 'text',
      label: 'Heading',
      required: true,
      maxLength: 90,
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable
    },
    {
      path: 'text',
      kind: 'text',
      label: 'Text',
      multiline: true,
      maxLength: 280,
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable
    },
    {
      path: 'image',
      kind: 'media',
      label: 'Image',
      acceptedKinds: ['image'],
      requireAlt: true,
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable
    },
    {
      path: 'link',
      kind: 'link',
      label: 'Link',
      required: true,
      requireLabel: true,
      allowedSchemes: ['internal', 'https', 'mailto'],
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable
    },
    {
      path: 'tone',
      kind: 'enum',
      label: 'Colour',
      options: [
        { value: 'accent', label: 'Accent' },
        { value: 'quiet', label: 'Quiet' }
      ],
      localization: 'shared',
      capabilities: valueOnly,
      permissions: editorWritable
    }
  ],
  translationGuidance:
    'Translate the heading, text, image description and link text. Point the link at the page in the same language. The colour is shared.',
  agentGuidance:
    'Use one call to action per page section. Keep the heading short and the link label a verb phrase.'
});
