<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import EditShell from '@carlinacms/sveltekit/components/editable/EditShell.svelte';
  import type { EditShellData } from '@carlinacms/sveltekit/components/editable/EditShell.svelte';
  import EditableLink from '@carlinacms/sveltekit/components/editable/EditableLink.svelte';
  import EditableMedia from '@carlinacms/sveltekit/components/editable/EditableMedia.svelte';
  import EditableSurface from '@carlinacms/sveltekit/components/editable/EditableSurface.svelte';
  import type EditableHarness from './EditableHarness.svelte';

  /** A site page whose snippets never render the controls they are given. */
  const {
    data,
    values
  }: {
    data: EditShellData;
    values: ComponentProps<typeof EditableHarness>['values'];
  } = $props();
</script>

<EditShell {data}>
  <EditableSurface id="test.surface">
    <EditableLink field="link" value={values.link}>
      {#snippet children(link)}<a class="cta" href={link.href}>
          {link.label}
        </a>{/snippet}
    </EditableLink>
    <EditableMedia field="image" value={values.image}>
      {#snippet children(media)}<img
          src={media.src}
          alt={media.alt}
        />{/snippet}
    </EditableMedia>
  </EditableSurface>
</EditShell>
