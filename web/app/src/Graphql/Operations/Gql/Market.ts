import { gql } from "@apollo/client"

//
// Codegen inputs only (exported to satisfy noUnusedLocals; never import). See Identity.ts.
// The desk polls DeskFeed once a second: the backend advances the simulated
// market on each read, so one round trip brings quotes, the selected
// instrument's book and candles, the tape, the news and the caller's blotter.
//

export const _MarketTradeFields = gql`
    fragment MarketTradeFields on MarketTrade {
        id
        symbol
        price
        quantity
        aggressorSide
        buyerName
        sellerName
        mine
        mySide
        time
    }
`

export const _MarketOrderFields = gql`
    fragment MarketOrderFields on MarketOrder {
        id
        symbol
        side
        orderType
        limitPrice
        quantity
        filledQuantity
        averageFillPrice
        status
        createdTime
    }
`

export const _DeskFeed = gql`
    query DeskFeed($symbol: String!) {
        marketSnapshot {
            serverTime
            tick
            quotes {
                id
                symbol
                name
                sector
                lastPrice
                prevClose
                change
                changePercent
                bid
                ask
                dayHigh
                dayLow
                volume
                tickDirection
            }
            tape {
                ...MarketTradeFields
            }
            traderTape {
                ...MarketTradeFields
            }
            news {
                id
                headline
                symbol
                sentiment
                time
            }
        }
        marketDepth(symbol: $symbol) {
            symbol
            name
            candleSeconds
            bids {
                price
                quantity
                orders
                mine
            }
            asks {
                price
                quantity
                orders
                mine
            }
            candles {
                start
                open
                high
                low
                close
                volume
            }
        }
        myMarketOrders(limit: 40) {
            ...MarketOrderFields
        }
        myMarketTrades(limit: 40) {
            ...MarketTradeFields
        }
        myMarketPositions {
            symbol
            quantity
            averageCost
            lastPrice
            realizedPnl
            unrealizedPnl
        }
    }
`

export const _PlaceMarketOrder = gql`
    mutation PlaceMarketOrder($input: PlaceMarketOrderInput!) {
        placeMarketOrder(input: $input) {
            order {
                ...MarketOrderFields
            }
            fills {
                ...MarketTradeFields
            }
        }
    }
`

export const _CancelMarketOrder = gql`
    mutation CancelMarketOrder($input: CancelMarketOrderInput!) {
        cancelMarketOrder(input: $input) {
            ...MarketOrderFields
        }
    }
`
