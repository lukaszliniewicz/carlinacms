<script lang="ts">
  import type { LocaleCode } from '@carlinacms/core/content-types';
  import type { PersonRecord } from '../types';
  import {
    fallbackLocaleMessages,
    type LocaleMessages
  } from '@carlinacms/sveltekit/i18n/messages';
  import { withPeopleLocaleMessages } from '../messages';
  import ResponsiveImage from '@carlinacms/sveltekit/components/ResponsiveImage.svelte';

  const {
    members,
    locale,
    messages = fallbackLocaleMessages(locale)
  }: {
    members: PersonRecord[];
    locale: LocaleCode;
    messages?: LocaleMessages;
  } = $props();
  const resolvedMessages = $derived(withPeopleLocaleMessages(messages, locale));
</script>

<section class="team-list" aria-labelledby="team-list-heading">
  <h2 id="team-list-heading" class="visually-hidden">
    {resolvedMessages.teamMembers}
  </h2>
  {#each members as member (member.id)}
    <article class="team-card">
      <figure>
        <ResponsiveImage
          src={member.image}
          source={member.imageMedia}
          alt={member.alt}
          width={member.imageWidth}
          height={member.imageHeight}
          sizes="(min-width: 760px) 220px, 40vw"
        />
        {#if member.credit}<figcaption>
            {resolvedMessages.photo}: {member.credit}
          </figcaption>{/if}
      </figure>
      <div>
        <h2>{member.name}</h2>
        <p>{member.summary}</p>
        <details>
          <summary
            aria-label={`${resolvedMessages.readBiography}: ${member.name}`}
          >
            {resolvedMessages.readBiography} — {member.name}
          </summary>
          <div class="biography">
            <!-- eslint-disable-next-line svelte/no-at-html-tags -- People biography HTML follows the server sanitization contract. -->
            {@html member.biographyHtml}
          </div>
        </details>
      </div>
    </article>
  {/each}
</section>
