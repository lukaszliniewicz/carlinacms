<script lang="ts">
  import EditableCollection from '@carlinacms/sveltekit/components/editable/EditableCollection.svelte';
  import EditableCollectionAdd from '@carlinacms/sveltekit/components/editable/EditableCollectionAdd.svelte';
  import EditableRichText from '@carlinacms/sveltekit/components/editable/EditableRichText.svelte';
  import EditableSurface from '@carlinacms/sveltekit/components/editable/EditableSurface.svelte';
  import EditableText from '@carlinacms/sveltekit/components/editable/EditableText.svelte';
  import EditableValue from '@carlinacms/sveltekit/components/editable/EditableValue.svelte';

  /** A page wrapped in one surface, as a home page or a gallery is. */
  const {
    page,
    values,
    withStory = false
  }: {
    page: { h1: string; introduction: string };
    values: {
      layout: string;
      story: string;
      facts: { id: string; value: string }[];
      slides: { id: string; caption: string }[];
    };
    /** Renders the rich-text field, which jsdom tests render on its own. */
    withStory?: boolean;
  } = $props();
</script>

<EditableSurface id="test.layout">
  <EditableValue field="layout" value={values.layout}>
    {#snippet children(layout)}
      <section class="layout" data-layout={layout}>
        <h1><EditableText page field="heading" value={page.h1} /></h1>
        <EditableValue page field="heading" value={page.h1}>
          {#snippet children(heading)}<p class="echo">{heading}</p>{/snippet}
        </EditableValue>
        <EditableValue page field="hero" value="split">
          {#snippet children(variant)}<p class="hero-variant">
              {String(variant)}
            </p>{/snippet}
        </EditableValue>
        <p class="misaddressed">
          <EditableText field="introduction" value={page.introduction} />
        </p>
        {#if withStory}
          <div class="story">
            <EditableRichText field="story" value={values.story} />
          </div>
        {/if}
        <dl class="facts">
          <EditableCollection field="facts" items={values.facts}>
            {#snippet item(fact, _index, controls)}<div class="fact">
                {@render controls?.()}
                <dd>
                  <EditableText field="value" value={fact.value} />
                </dd>
              </div>{/snippet}
          </EditableCollection>
        </dl>
        <div class="slider">
          <EditableCollection field="slides" items={values.slides}>
            {#snippet item(slide, _index, controls)}<figure class="slide">
                <figcaption>
                  <EditableText
                    field="caption"
                    value={slide.caption}
                  />{@render controls?.()}
                  <span class="slide-count"
                    ><EditableValue field="slides" value={values.slides}
                      >{#snippet children(
                        list
                      )}{list.length}{/snippet}</EditableValue
                    ></span
                  >
                </figcaption>
              </figure>{/snippet}
          </EditableCollection>
        </div>
        <p class="slider-add"><EditableCollectionAdd field="slides" /></p>
        <EditableValue field="slides" value={values.slides}>
          {#snippet children(slides)}<ol class="thumbs">
              {#each slides as slide (slide.id)}<li>{slide.caption}</li>{/each}
            </ol>{/snippet}
        </EditableValue>
      </section>
    {/snippet}
  </EditableValue>
</EditableSurface>
