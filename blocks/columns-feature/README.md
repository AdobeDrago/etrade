# Columns Feature

Use a **Columns Feature** table with an image in one cell and authored copy in the other. Put an optional eyebrow paragraph, H2 heading, supporting paragraphs, and standalone CTA links in the copy cell. Images and links within paragraphs keep their authored alternative text and destinations.

The first standalone CTA is primary; later CTAs are secondary. Decorative arrows come from the shared action helper. Imported duplicate arrow links are normalized into one accessible link.

## Theme and layout

The block inherits `dark` from its section; other sections use `light`. Explicit **Columns Feature (light)** or **Columns Feature (dark)** options override that default for the component. **Columns Feature (image-right, dark)** places the image on the right on desktop. Theme choices do not alter neighboring sections.

From 900px, the two cells sit side by side. Below that breakpoint, copy comes before the image. Content wraps within the available width. Omitted cells and CTAs remain usable.

## Migration review

This component is migrated on `et-columns-feature`. Review its changes against `develop`.

Preview: https://et-columns-feature--etrade--AdobeDrago.aem.page/home

Authored content is transferred separately. Existing sandbox integration and campaign limitations still apply.

## Style ownership

The block stylesheet owns both the component and its feature-specific surrounding section styles. Section selectors require this block to be present; `:where()` preserves their existing specificity. Shared homepage section spacing remains in `styles/styles.css`.

**Columns Feature (Media First)** keeps the image before the copy on mobile, as
used by the current homepage brokerage feature and Planning retirement feature.
Combine it with Dark or Outline as needed. The default reading/layout order is
unchanged. **Award** limits logo media to 200px for the brokerage recognition
section.

**Columns Feature (Dark, Media First, Outline, Band, Overlap)** places the
copy in a bordered panel over the image. Put the image in the first cell and
the copy in the second cell of the same row. On smaller screens, the panel
overlaps the bottom of the image. For the Brokerage layout, set the section
Theme to `Charcoal`, Background to `inverse-raised`, and Spacing to `xl`. When
the section sets Spacing, that spacing replaces the band's own vertical padding.
Planning's "Speak to a pro" uses the same options without Outline, for a filled
action.

## Shared style system

Explicit Light/Dark block options keep precedence. Otherwise the block reads both legacy dark sections and authored Color Scheme metadata. Band and Award keep a surface matching their selected theme. Narrow section cells stack media and copy, and Section Metadata owns the surrounding layout. See the [shared component styles](../../README.md#shared-component-styles) for ownership and validation on `etrade-style`.
