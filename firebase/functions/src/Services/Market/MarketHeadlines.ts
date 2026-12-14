// Made-up headlines about the made-up companies of the simulated market.
// {name} is the company, {symbol} its ticker. Positive ones lift the
// simulated fair value, negative ones drop it.

const positive = [
    "{name} wins multi-year supply deal; shares bid",
    "{name} beats quarterly estimates on record volumes",
    "{name} raises full-year guidance after strong demand",
    "Analysts upgrade {symbol} to overweight on margin outlook",
    "{name} announces buyback of up to 5% of shares",
    "{name} unveils next-generation product line at investor day",
    "{name} secures regulatory approval ahead of schedule",
    "Report: {name} in talks to acquire smaller rival",
]

const negative = [
    "{name} misses estimates as costs climb",
    "{name} cuts outlook, citing softer orders",
    "Analysts downgrade {symbol} on valuation concerns",
    "{name} delays flagship launch to next quarter",
    "{name} faces supply disruption at main plant",
    "{name} CFO to step down; search under way",
    "Short seller report targets {name} accounting",
    "{name} recalls batch of units after quality review",
]

const macro = [
    "Simulated central bank holds rates; desks see two cuts next year",
    "Index futures edge higher in quiet pre-session trade",
    "Volatility gauge eases as risk appetite returns",
    "Freight rates firm for a third straight week",
    "Treasury curve steepens after strong jobs print",
    "Commodity complex mixed; metals bid, energy offered",
]

export interface Headline {
    text: string
    sentiment: number
}

export function companyHeadline(name: string, symbol: string, random: () => number = Math.random): Headline {
    const good = random() < 0.5
    const pool = good ? positive : negative
    const template = pool[Math.floor(random() * pool.length)] ?? pool[0]
    return {
        text: template.replaceAll("{name}", name).replaceAll("{symbol}", symbol),
        sentiment: good ? 1 : -1,
    }
}

export function macroHeadline(random: () => number = Math.random): Headline {
    return { text: macro[Math.floor(random() * macro.length)] ?? macro[0], sentiment: 0 }
}
