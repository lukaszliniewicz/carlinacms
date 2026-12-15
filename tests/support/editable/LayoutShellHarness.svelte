<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import EditShell from '@carlinacms/sveltekit/components/editable/EditShell.svelte';
  import type { EditShellData } from '@carlinacms/sveltekit/components/editable/EditShell.svelte';
  import LayoutPage from './LayoutPage.svelte';

  const {
    data,
    values,
    withStory = false
  }: {
    data: EditShellData;
    values: ComponentProps<typeof LayoutPage>['values'];
    withStory?: boolean;
  } = $props();
</script>

<EditShell {data}>
  <LayoutPage page={data.page} {values} {withStory} />
</EditShell>
