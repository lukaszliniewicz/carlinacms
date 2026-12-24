<script lang="ts">
  import { protectEditorStyles } from '@carlinacms/sveltekit/editor/protected-styles';
  import tokens from './admin/profile-tokens.css?inline';
  import page from './admin/editor-profile/page.css?inline';
  import reset from './admin/editor-profile/reset.css?inline';
  import placement from './editable/edit-placement.css?inline';
  import content from './admin/editor-profile/content.css?inline';
  import base from './admin/editor-profile/base.css?inline';
  import controls from './admin/editor-profile/controls.css?inline';

  const styles = [
    tokens,
    page,
    reset,
    placement,
    content,
    protectEditorStyles(base + controls)
  ].join('\n');
</script>

<svelte:head>
  <!-- This is a trusted, build-processed package stylesheet. Import this
       component only from an awaited edit-only view, not a public layout. -->
  <!-- eslint-disable-next-line svelte/no-at-html-tags -- Only the code-owned package stylesheet is interpolated. -->
  {@html `<style data-carlinacms-editor>${styles}</style>`}
</svelte:head>
