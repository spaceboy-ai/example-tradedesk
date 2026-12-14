import { Spinner } from "@ui"
import React, { lazy, Suspense } from "react"
import { Navigate, Route, Routes, useLocation } from "react-router-dom"
import { activePack, PackKey } from "./Config/activePack"
import { MarketingLinkInterceptor } from "./Config/MarketingLinkInterceptor"
import { PageviewBeacon } from "./Config/PageviewBeacon"
import { ScrollReset } from "./Config/ScrollReset"
import { marketingHomePage, projectManifest } from "./Config/projectManifest"
import { ProtectedRoutes } from "./Config/ProtectedRoutes"
import { defaultRoutePath, routes } from "./Config/Router"
import PublishedFreeFooter from "./View/Site/PublishedFreeFooter"

// Every pack page is lazy-loaded so the shipped bundle stays constant as the
// pack catalog grows: a customer's app only downloads the views it renders,
// not every template's code.
const BlankPage = lazy(() => import("./View/Blank/BlankPage"))
const LoginPage = lazy(() => import("./View/LoginPage/LoginPage"))
const ThemeGalleryPage = lazy(() => import("./View/ThemeGallery/ThemeGalleryPage"))
const MarketingGalleryPage = lazy(() => import("./View/MarketingGallery/MarketingGalleryPage"))
const AppChromeGalleryPage = lazy(() => import("./View/AppChromeGallery/AppChromeGalleryPage"))
const OrdersExemplarPage = lazy(() => import("./View/OrdersExemplar/OrdersExemplarPage"))
const ConsoleGalleryPage = lazy(() => import("./View/ConsoleGallery/ConsoleGalleryPage"))
const LandingKernelPage = lazy(() => import("./View/Landing/LandingPage"))
const TestCheckoutPage = lazy(() => import("./View/Shop/TestCheckoutPage"))
const CheckoutSuccessPage = lazy(() => import("./View/Shop/CheckoutSuccessPage"))
const CheckoutCancelledPage = lazy(() => import("./View/Shop/CheckoutCancelledPage"))
const SubscribePage = lazy(() => import("./View/Billing/SubscribePage"))
const TestBillingPage = lazy(() => import("./View/Billing/TestBillingPage"))
const AppLayout = lazy(() => import("./View/Navbar/AppLayout"))
const SettingsPage = lazy(() => import("./View/Settings/SettingsPage"))
const TeamPage = lazy(() => import("./Team/TeamPage"))
const SitePage = lazy(() => import("./View/Site/SitePage"))
// <ia:page-imports> managed by scripts/scaffold-ia.mjs — do not edit inside.
const DeskPage = lazy(() => import("./View/Desk/DeskPage"))
// </ia:page-imports>

/** The active pack owns `/`. */
const homePageByPack: Record<PackKey, () => React.ReactElement> = {
    blank: () => <BlankPage />,
    // The auth pack's product IS the kernel's account flows: land on login.
    auth: () => <NavigateToLogin />,
}

/**
 * The auth pack's home redirect. Auth emails and OAuth land on the site root
 * carrying credentials in the URL (`#access_token=...`), and the auth client
 * parses them from the URL asynchronously — so the redirect must carry
 * search + hash along to /login, or signing in via an email link silently
 * drops the session.
 */
function NavigateToLogin(): React.ReactElement {
    const location = useLocation()
    return (
        <Navigate
            to={{ pathname: routes.login.path, search: location.search, hash: location.hash }}
            replace
        />
    )
}

function HomePage(): React.ReactElement {
    // A manifest marketing page at "/" (repobot.project.json) outranks the
    // pack map: projects provisioned with an IA get their marketing home even
    // on the blank pack, while pack-owned homes keep working without one.
    const manifestHome = marketingHomePage()
    if (manifestHome !== undefined) {
        return <SitePage pageId={manifestHome.id} />
    }
    return (homePageByPack[activePack.key] ?? homePageByPack.blank)()
}

function RouteFallback(): React.ReactElement {
    return (
        <div style={{ display: "flex", justifyContent: "center", paddingTop: "40vh" }}>
            <Spinner size="lg" />
        </div>
    )
}

export default function App(): React.ReactElement {
    return (
        <Suspense fallback={<RouteFallback />}>
            {/* First-party analytics: one cookieless ping per route change. */}
            <PageviewBeacon />
            {/* Marketing anchors ride the SPA router — no full reloads. */}
            <MarketingLinkInterceptor />
            {/* New pages start at the top; back/forward keep their place. */}
            <ScrollReset />
            <Routes>
                <Route path={routes.home.path} element={<HomePage />} />
                <Route path={routes.checkoutTest.path} element={<TestCheckoutPage />} />
                <Route path={routes.checkoutSuccess.path} element={<CheckoutSuccessPage />} />
                <Route path={routes.checkoutCancelled.path} element={<CheckoutCancelledPage />} />
                {/* Subscription journey: these gate on auth in-page (signed-out
                    visitors go to sign-up / sign-in) rather than ProtectedRoutes,
                    because a pricing-page CTA must welcome new visitors. */}
                <Route path={routes.subscribe.path} element={<SubscribePage />} />
                <Route path={routes.billingTest.path} element={<TestBillingPage />} />
                {/* All auth entry points render the same surface; LoginPage
                    reads the pathname to pick the starting view. */}
                <Route path={routes.login.path} element={<LoginPage />} />
                <Route path={routes.signup.path} element={<LoginPage />} />
                <Route path={routes.forgotPassword.path} element={<LoginPage />} />
                <Route path={routes.resetPassword.path} element={<LoginPage />} />
                <Route path={routes.magicLink.path} element={<LoginPage />} />
                <Route path={routes.theme.path} element={<ThemeGalleryPage />} />
                <Route path={routes.marketingGallery.path} element={<MarketingGalleryPage />} />
                <Route path={routes.appChromeGallery.path} element={<AppChromeGalleryPage />} />
                <Route path={routes.ordersExemplar.path} element={<OrdersExemplarPage />} />
                <Route path={routes.consoleGallery.path} element={<ConsoleGalleryPage />} />
                <Route path={routes.landing.path} element={<LandingKernelPage />} />
                {/* Public marketing pages from repobot.project.json (docs/project-ia.md). */}
                {projectManifest.marketing.pages
                    .filter((page) => page.path !== "/")
                    .map((page) => (
                        <Route key={page.id} path={page.path} element={<SitePage pageId={page.id} />} />
                    ))}
                <Route element={<ProtectedRoutes />}>
                    <Route element={<AppLayout />}>
                        <Route path={routes.settings.path} element={<SettingsPage />} />
                        <Route path={routes.team.path} element={<TeamPage />} />
                        {/* <ia:protected-routes> managed by scripts/scaffold-ia.mjs — do not edit inside. */}
                        <Route path={routes.desk.path} element={<DeskPage />} />
                        {/* </ia:protected-routes> */}
                    </Route>
                </Route>
                <Route path="*" element={<Navigate to={defaultRoutePath} replace />} />
            </Routes>
            <PublishedFreeFooter />
        </Suspense>
    )
}
