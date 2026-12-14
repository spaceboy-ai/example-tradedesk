import React from "react"
import * as styles from "./BlankPage.styles.css"

/**
 * The blank starter: the first page every new project shows. Neutral and
 * copy-free on purpose: a near-black page with one resting block cursor,
 * nothing else. It carries no platform branding (the app is the customer's,
 * not Spaceboy's) and no stand-in copy a visitor could mistake for the
 * product. Replace it with the app's real home once the product has one.
 *
 * Until November 2026 this was the Spaceboy crayon-rocket night scene,
 * mirrored by the platform's workspace placeholder and customer-site holding
 * page. That mirror is gone: the platform's holding page now wears the
 * Spaceboy house style, and this page stays the project's own.
 */
export default function BlankPage(): React.ReactElement {
    return (
        <div className={styles.page}>
            <span
                className={styles.cursor}
                role="img"
                aria-label="An empty page with a resting cursor, waiting for the app to be built"
            />
        </div>
    )
}
