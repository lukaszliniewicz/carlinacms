<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import EditShell from '@carlinacms/sveltekit/components/editable/EditShell.svelte';
  import type { EditShellData } from '@carlinacms/sveltekit/components/editable/EditShell.svelte';
  import EditableHarness from './EditableHarness.svelte';

  const {
    data,
    values
  }: {
    data: EditShellData;
    values: ComponentProps<typeof EditableHarness>['values'];
  } = $props();
</script>

<EditShell {data}>
  <EditableHarness page={data.page} {values} />
</EditShell>
