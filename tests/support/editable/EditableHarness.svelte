<script lang="ts">
  import EditableCollection from '@carlinacms/sveltekit/components/editable/EditableCollection.svelte';
  import EditableLink from '@carlinacms/sveltekit/components/editable/EditableLink.svelte';
  import EditableMedia from '@carlinacms/sveltekit/components/editable/EditableMedia.svelte';
  import EditableRichText from '@carlinacms/sveltekit/components/editable/EditableRichText.svelte';
  import EditableSurface from '@carlinacms/sveltekit/components/editable/EditableSurface.svelte';
  import EditableText from '@carlinacms/sveltekit/components/editable/EditableText.svelte';
  import EditableVisible from '@carlinacms/sveltekit/components/editable/EditableVisible.svelte';

  /** A site page built only from edit primitives, as a site would write it. */
  const {
    page,
    values,
    noteVisible = true
  }: {
    page: { h1: string; introduction: string; bodyHtml: string };
    values: {
      label?: string;
      note?: string;
      link?: { href: string; label?: string };
      image?: { src: string; alt?: string };
      cards: { id: string; title: string }[];
    };
    noteVisible?: boolean;
  } = $props();
</script>

<h1><EditableText field="heading" value={page.h1} /></h1>
<p class="intro">
  <EditableText field="introduction" value={page.introduction} />
</p>
<EditableSurface id="test.surface">
  <p class="label"><EditableText field="label" value={values.label} /></p>
  <EditableLink field="link" value={values.link}>
    {#snippet children(link, controls)}<a class="cta" href={link.href}>
        {link.label}
      </a>{@render controls?.()}{/snippet}
  </EditableLink>
  <EditableMedia field="image" value={values.image}>
    {#snippet children(media, controls)}<figure class="frame">
        <img src={media.src} alt={media.alt} />{@render controls?.()}
      </figure>{/snippet}
  </EditableMedia>
  <EditableVisible field="note" visible={noteVisible}>
    <p class="note"><EditableText field="note" value={values.note} /></p>
  </EditableVisible>
  <ul class="cards">
    <EditableCollection field="cards" items={values.cards}>
      {#snippet item(card, _index, controls)}<li class="card">
          {@render controls?.()}<EditableText
            field="title"
            value={card.title}
          />
        </li>{/snippet}
    </EditableCollection>
  </ul>
</EditableSurface>
<div class="body"><EditableRichText field="body" value={page.bodyHtml} /></div>
