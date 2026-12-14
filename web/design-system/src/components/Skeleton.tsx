import React from "react"
import * as styles from "./Skeleton.styles.css"

export interface SkeletonProps {
    width?: number | string
    height?: number | string
    style?: React.CSSProperties
}

export function Skeleton({ width = "100%", height = 16, style }: SkeletonProps): React.ReactElement {
    // data-design-loading: design:shoot waits for it to go before shooting a filled screen.
    return (
        <span
            aria-hidden="true"
            data-design-loading=""
            className={styles.skeleton}
            style={{ width, height, ...style }}
        />
    )
}
