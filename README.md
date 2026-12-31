# Cookbook for Home Assistant

A cookbook inside Home Assistant with a choice of **Local** or **Nextcloud** storage.
Browse, search and categorize recipes, scale servings, use cooking timers, send ingredients
to your HA shopping list, edit recipes and import them from recipe websites.
**Cook mode** shows one step at a time in large type with its ingredients and timers,
in front of the recipe photo. With local storage, each step can have its own photo.
Colors follow the active Home Assistant theme, light or dark.
English and German are supported.

## Install with GitHub / HACS

Requires Home Assistant 2025.1 or newer. Tested with Home Assistant 2026.10.4.

1. In HACS, open **Custom repositories**.
2. Add `https://github.com/doctorspreter/homeassistant_nextcloud_cookbook`, category **Integration**.
3. Download **Cookbook** and restart Home Assistant.
4. Open **Settings → Devices & services → Add integration → Cookbook**.
5. Choose **Local (Home Assistant)** or **Nextcloud**, and optionally your shopping list.

Local mode needs no Nextcloud server, account, PHP service or additional container.
Nextcloud mode requires the Nextcloud Cookbook app and an app password.

Manual installation: copy `custom_components/nc_cookbook` from a GitHub release into
`/config/custom_components/`, then restart Home Assistant. Forgejo is the development
source; installation and updates use GitHub.

## Switch storage

Open **Settings → Devices & services → Cookbook → Configure**.
Existing installations keep using Nextcloud until you change the storage mode.

When switching from Nextcloud to Local, a separate question offers to copy **all recipes
and images**. A progress screen stays open during the copy. Nextcloud originals are never
changed. The local collection is committed only after the complete copy succeeds; a failed
copy leaves the previous mode active and can be retried.

Choosing not to copy opens the existing local collection (empty on first use). Switching
back to Nextcloud opens the Nextcloud collection. There is **no automatic synchronization**
in either direction. Repeated transfers skip recipes previously copied from the same
Nextcloud account, preserving local edits and deletions; new remote recipes are added.

## Local files and backups

Recipe JSON and images live in `/config/nc_cookbook/<storage-id>/`, outside the installed
integration folder. Include this folder in your Home Assistant backups. HACS updates do
not replace it. Removing a config entry does not delete recipe files.

Each stored recipe uses Schema.org Recipe fields. Additional fields (for example nutrition)
are preserved when editing. Imported images are downloaded locally. Reading and editing
stored recipes works without internet. Importing a website or a new image URL requires
internet. Website imports support JSON-LD and HTML microdata; sites without readable
Recipe markup, behind a login, or requiring JavaScript may not import. Only public HTTP(S)
website/image URLs are accepted; private addresses and SVG files are rejected.

## Step photos

In local mode, **Edit → Instructions → Add photo** attaches an optional photo to a step, on
phones directly from the camera. It appears below the step and in cook mode. Photos are
reduced to 1600 pixels and stored without camera metadata such as the location. Removing a
photo or deleting the recipe also deletes the file. The Nextcloud Cookbook format has no step
photos, so they are not available in Nextcloud mode.

## Timers on a voice assistant

Choose **Timer devices** in **Settings → Devices & services → Cookbook → Configure**. Cook mode
then starts its timers there, for example on a Home Assistant Voice Preview Edition: the device
shows and rings them, and "stop the timer" works by voice. Cook mode follows changes made on the
device. Timers keep running when cook mode is closed and reappear when the recipe is opened in
cook mode again. If no device is reachable, the timer runs in the browser as before.

This needs a Home Assistant version with timer lists (tested with 2026.12.4) and a device that
offers a `timer_list` entity. Without a selection, timers run in the browser.

## Notes are a separate integration

Cookbook 2.0 contains **no Notes backend or Notes card**. Install
[Nextcloud Notes](https://github.com/doctorspreter/homeassistant_nextcloud_notes)
separately through HACS if you used the earlier locally bundled Notes feature. Add that
integration before removing the old Cookbook configuration: Notes setup suggests the
previous account and accepts a blank password to adopt the saved app password.
The card type `custom:nc-notes-card` and resource `/nc_notes/nc-notes-card.js` stay the same.

## Security and implementation

Recipe and Notes APIs require a Home Assistant login. Nextcloud passwords remain on the
server in HA configuration storage; protect your configuration and backups. The cookbook
panel uses the current HA session and short-lived signed image URLs. Nextcloud HTTPS
certificates are validated. A configured shopping list is used for ingredient additions.

The local backend is an independent Python implementation of Schema.org Recipe storage
and import, compatible with the data format used by Nextcloud Cookbook. No Nextcloud PHP
source or AGPL components are included. This project retains its MIT license.

## Development and releases

Work is maintained on Forgejo in `projekte/homeassistant_nextcloud_cookbook`.
Publishing a Forgejo release triggers the existing Git-Spiegel service to publish the
release commit and tag to the matching GitHub repository. HACS reads the GitHub release.

Tests in a Home Assistant Python environment:

```sh
python -m unittest discover -s tests -v
node tests/frontend.cjs
```

## 2.3.0

- Cook mode timers can run on voice assistants and other devices with a timer list.

## 2.2.0

- Cook mode uses the recipe photo as its background.
- Optional photos for single steps (local storage).

## 2.0.0

- Choose Local or Nextcloud during setup and in integration options.
- Optional, transactional recipe and image migration with progress and retry.
- Local recipe editing, categories, images and website import.
- Preserve shopping list selection and existing Nextcloud configuration.
- Separate Nextcloud Notes into its own HACS integration.
- Authenticated recipe API and safe website downloads.
