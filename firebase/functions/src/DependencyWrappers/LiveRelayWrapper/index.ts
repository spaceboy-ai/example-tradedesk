import { isTest } from "../../Utils/Environment.js"
import { FakeLiveRelayWrapper } from "./FakeLiveRelayWrapper.js"
import { HttpLiveRelayWrapper } from "./HttpLiveRelayWrapper.js"
import { LiveRelayWrapper } from "./LiveRelayWrapper.js"

export * from "./FakeLiveRelayWrapper.js"
export * from "./HttpLiveRelayWrapper.js"
export * from "./LiveRelayWrapper.js"

let instance: LiveRelayWrapper | undefined

/** The relay client the live kernel uses: HTTP, or a recording fake in tests. */
export function getLiveRelayWrapper(): LiveRelayWrapper {
    instance ??= isTest() ? new FakeLiveRelayWrapper() : new HttpLiveRelayWrapper()
    return instance
}

/** Test-only: substitutes a wrapper (pass undefined to restore the default). */
export function setLiveRelayWrapperForTests(wrapper: LiveRelayWrapper | undefined): void {
    instance = wrapper
}
