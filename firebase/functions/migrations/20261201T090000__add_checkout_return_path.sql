-- Payments kernel: where the checkout journey hands the buyer back, and the
-- product's own confirmation sentence.
-- Matches src/Data/Payments/CheckoutSession.ts exactly.
--
-- return_path is an optional same-origin path ("/orders", "/app/welcome?x=1")
-- the caller asked for; the service validates it (single leading "/", no
-- scheme, no "//", length-capped) before it is stored. The kernel's success
-- page sends the buyer there (with ?session=<id>) once payment is verified,
-- and the cancelled page links back to it. success_message is the product
-- snapshot of PaymentProduct.successMessage (server-side catalog, never
-- client input). Both null on existing rows: the journey behaves as before.

ALTER TABLE checkout_sessions
    ADD COLUMN return_path text,
    ADD COLUMN success_message text;
