# Banner Offer

Merge authored cells containing an optional image, heading, terms, promo code and
standalone CTA paragraphs. A dark offer with one CTA and no image is centered,
matching Platforms. An image creates the desktop brokerage split; mobile omits
the decorative banner image. In the split, the image fills half the banner and the
copy is centred vertically beside it, with the secondary link five twelfths across. `Light` preserves the compact homepage layout.
Inline terms links remain in their paragraphs. Two standalone links become a
primary CTA and secondary arrow link.

Blank rows are skipped; extra content cells are combined. Rich text, tracking URLs,
inline links and superscripts remain authored. Standalone link paragraphs become
styled actions. Use stable disclosure IDs in `<sup>` when the page uses a disclosure
set; the footer resolves their displayed numbers.

**Banner Offer (Compact)** is the dark horizontal tax feature on Planning. It
uses an optional thumbnail, heading, description, and outline action. Its section
becomes a full-width dark band, so give the block a section of its own. Desktop
places an 80px thumbnail, the copy, and a light-on-dark action in one row; the
image is hidden on phones.

## Shared style system

This block consumes the shared color, typography, spacing, border, focus and applicable motion tokens. Narrow section cells and enlarged text reflow within the block. Authored Section Metadata takes precedence over legacy surrounding section styles; content, links and existing interactions are preserved. See the [shared component styles](../../README.md#shared-component-styles) for ownership and validation on `etrade-style`.
