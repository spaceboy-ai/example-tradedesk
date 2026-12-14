import React from "react"
import * as styles from "./Spinner.styles.css"

export interface SpinnerProps {
    size?: "sm" | "md" | "lg"
    "aria-label"?: string
}

export function Spinner({
    size = "md",
    "aria-label": ariaLabel = "Loading",
}: SpinnerProps): React.ReactElement {
    // data-design-loading: design:shoot waits for it to go before shooting a filled screen.
    return (
        <span
            role="status"
            aria-label={ariaLabel}
            data-design-loading=""
            className={`${styles.spinner} ${styles.size[size]}`}
        />
    )
}
