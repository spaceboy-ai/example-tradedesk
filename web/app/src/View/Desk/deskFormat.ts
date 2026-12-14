export function price(value: number | null | undefined): string {
    return value === null || value === undefined ? "—" : value.toFixed(2)
}

export function signed(value: number, digits = 2): string {
    const text = Math.abs(value).toFixed(digits)
    return value > 0 ? `+${text}` : value < 0 ? `-${text}` : text
}

export function quantity(value: number): string {
    return Math.round(value).toLocaleString("en-US")
}

export function compact(value: number): string {
    if (value >= 1_000_000) {
        return `${(value / 1_000_000).toFixed(2)}M`
    }
    if (value >= 10_000) {
        return `${(value / 1000).toFixed(1)}K`
    }
    return quantity(value)
}

export function clock(iso: string | Date): string {
    const date = typeof iso === "string" ? new Date(iso) : iso
    return date.toLocaleTimeString("en-GB", { hour12: false })
}

export function tone(value: number): "up" | "down" | "flat" {
    return value > 0 ? "up" : value < 0 ? "down" : "flat"
}
