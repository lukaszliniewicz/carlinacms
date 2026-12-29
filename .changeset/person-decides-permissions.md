---
'@carlinacms/agent': minor
'@carlinacms/core': minor
'@carlinacms/sveltekit': minor
---

You decide what a connected app may do, whatever it asks for. The screen that
authorises an app now lists every permission your account may grant, even when
the app requests a fixed few, and marks the ones it asked for. Only everyday
content work starts ticked. When an app you connected before asks for more, your
earlier choice is ticked instead.

Under Agent access, "Change permissions" adds or removes permissions of a
connected app without a new sign-in. A removal counts from the app's next
request. After an addition the app renews its access once, so permissions that
publish, delete or touch payments still last 15 minutes at a time. Only the
person who connected an app can add to it, and agents have no tool for this.

The list of permissions for an app password now describes each one. Before,
several that change or delete things were described as reading.

Migration: None for connected apps, which keep their permissions. A site with
its own consent screen can no longer grant administrator permissions, such as
publishing, bookings or payments, through that screen: it might start with
everything ticked, and since 0.17.0 many apps ask for everything. Use the
platform's screen, or follow "Connecting a client with OAuth" in
`docs/agent-access.md`.
