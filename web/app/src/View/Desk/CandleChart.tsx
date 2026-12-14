import React, { useEffect, useRef, useState } from "react"
import * as styles from "./DeskPage.styles.css"
import { palette } from "./DeskPage.styles.css"

export interface Candle {
    start: string
    open: number
    high: number
    low: number
    close: number
    volume: number
}

interface CandleChartProps {
    candles: Candle[]
    lastPrice: number | null
    candleSeconds: number
}

const AXIS_WIDTH = 58
const TIME_AXIS = 16
const VOLUME_SHARE = 0.18

function niceStep(range: number, targetTicks: number): number {
    const raw = range / Math.max(1, targetTicks)
    const power = Math.pow(10, Math.floor(Math.log10(raw)))
    const scaled = raw / power
    const nice = scaled < 1.5 ? 1 : scaled < 3 ? 2 : scaled < 7 ? 5 : 10
    return nice * power
}

/**
 * A candlestick chart drawn as SVG: the kernel's ChartCard has line, area,
 * bar and donut, not candles, so the desk draws its own (no chart library).
 */
export function CandleChart({ candles, lastPrice, candleSeconds }: CandleChartProps): React.ReactElement {
    const wrapRef = useRef<HTMLDivElement>(null)
    const [size, setSize] = useState({ width: 600, height: 300 })

    useEffect(() => {
        const element = wrapRef.current
        if (element === null) {
            return
        }
        const observer = new ResizeObserver(([entry]) => {
            if (entry !== undefined) {
                setSize({ width: entry.contentRect.width, height: entry.contentRect.height })
            }
        })
        observer.observe(element)
        return () => observer.disconnect()
    }, [])

    const { width, height } = size
    const plotWidth = Math.max(50, width - AXIS_WIDTH)
    const plotHeight = Math.max(50, height - TIME_AXIS)
    const priceHeight = plotHeight * (1 - VOLUME_SHARE)
    const slot = plotWidth / Math.max(candles.length, 40)
    const visible = candles.slice(-Math.floor(plotWidth / Math.max(slot, 4)))

    let low = Math.min(...visible.map((candle) => candle.low), lastPrice ?? Infinity)
    let high = Math.max(...visible.map((candle) => candle.high), lastPrice ?? -Infinity)
    if (!Number.isFinite(low) || !Number.isFinite(high)) {
        low = 0
        high = 1
    }
    const pad = (high - low) * 0.08 || high * 0.002 || 1
    low -= pad
    high += pad
    const y = (value: number): number => 6 + ((high - value) / (high - low)) * (priceHeight - 12)
    const maxVolume = Math.max(1, ...visible.map((candle) => candle.volume))
    const step = niceStep(high - low, 6)
    const ticks: number[] = []
    for (let value = Math.ceil(low / step) * step; value <= high; value += step) {
        ticks.push(value)
    }
    const bodyWidth = Math.max(2, slot * 0.62)
    const x = (index: number): number => plotWidth - (visible.length - index - 0.5) * slot
    const lastY = lastPrice === null ? null : y(lastPrice)
    const lastCandle = visible[visible.length - 1]
    const lastUp = lastCandle === undefined || lastCandle.close >= lastCandle.open

    return (
        <div ref={wrapRef} className={styles.chartWrap}>
            <svg className={styles.chartSvg} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
                {ticks.map((value) => (
                    <g key={value}>
                        <line
                            x1={0}
                            x2={plotWidth}
                            y1={y(value)}
                            y2={y(value)}
                            stroke={palette.rule}
                            strokeWidth={1}
                        />
                        <text x={plotWidth + 6} y={y(value) + 4} fill={palette.inkFaint} fontSize={10}>
                            {value.toFixed(step < 0.1 ? 2 : step < 1 ? 1 : 0)}
                        </text>
                    </g>
                ))}
                <line x1={0} x2={plotWidth} y1={priceHeight} y2={priceHeight} stroke={palette.rule} />
                {visible.map((candle, index) => {
                    const rising = candle.close >= candle.open
                    const color = rising ? palette.up : palette.down
                    const top = y(Math.max(candle.open, candle.close))
                    const bottom = y(Math.min(candle.open, candle.close))
                    const volumeHeight = (candle.volume / maxVolume) * (plotHeight * VOLUME_SHARE - 4)
                    return (
                        <g key={candle.start}>
                            <line
                                x1={x(index)}
                                x2={x(index)}
                                y1={y(candle.high)}
                                y2={y(candle.low)}
                                stroke={color}
                                strokeWidth={1}
                            />
                            <rect
                                x={x(index) - bodyWidth / 2}
                                y={top}
                                width={bodyWidth}
                                height={Math.max(1, bottom - top)}
                                fill={rising ? palette.ground : color}
                                stroke={color}
                                strokeWidth={1}
                            />
                            <rect
                                x={x(index) - bodyWidth / 2}
                                y={plotHeight - volumeHeight}
                                width={bodyWidth}
                                height={volumeHeight}
                                fill={color}
                                opacity={0.35}
                            />
                        </g>
                    )
                })}
                {visible
                    .map((candle, index) => ({ candle, index }))
                    .filter(({ index }) => index % Math.max(1, Math.round(90 / slot)) === 0)
                    .map(({ candle, index }) => (
                        <text
                            key={`t${candle.start}`}
                            x={x(index)}
                            y={height - 4}
                            fill={palette.inkFaint}
                            fontSize={9.5}
                            textAnchor="middle"
                        >
                            {new Date(candle.start).toLocaleTimeString("en-GB", { hour12: false })}
                        </text>
                    ))}
                {lastY !== null && lastPrice !== null ? (
                    <g>
                        <line
                            x1={0}
                            x2={plotWidth}
                            y1={lastY}
                            y2={lastY}
                            stroke={lastUp ? palette.up : palette.down}
                            strokeDasharray="3 3"
                            strokeWidth={1}
                        />
                        <rect
                            x={plotWidth + 1}
                            y={lastY - 8}
                            width={AXIS_WIDTH - 2}
                            height={16}
                            fill={lastUp ? palette.up : palette.down}
                        />
                        <text
                            x={plotWidth + 6}
                            y={lastY + 4}
                            fill={palette.ground}
                            fontSize={10.5}
                            fontWeight={700}
                        >
                            {lastPrice.toFixed(2)}
                        </text>
                    </g>
                ) : null}
                <text x={8} y={16} fill={palette.inkFaint} fontSize={10}>
                    {candleSeconds}s candles · simulated
                </text>
            </svg>
        </div>
    )
}
