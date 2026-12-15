<script lang="ts">
  import editorStyles from './admin/editor-profile.css?inline';
</script>

<svelte:head>
  <!-- This is a trusted, build-processed package stylesheet. Import this
       component only from an awaited edit-only view, not a public layout. -->
  <!-- eslint-disable-next-line svelte/no-at-html-tags -- Only the code-owned package stylesheet is interpolated. -->
  {@html `<style data-carlinacms-editor>${editorStyles}</style>`}
</svelte:head>
