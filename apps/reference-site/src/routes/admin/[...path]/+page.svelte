<script lang="ts">
  const { data, form } = $props();
  const Screen = $derived(data.adminScreenComponent);
</script>

<Screen {data} {form} />
