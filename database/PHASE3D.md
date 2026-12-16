# Phase 3D interface and print checks

## Revisions for the final document

| Section | What to update |
|---|---|
| Resident manual | Keep the existing request steps. The bottom navigation fits narrow screens and the side navigation scrolls on short displays. |
| Staff and administrator manuals | Below 1024 CSS pixels, open Menu to navigate, change a password or log out. Press Escape to dismiss the menu. Wider screens retain a sidebar. Staff review access still depends on permission. |
| Transaction history | Administrators can open Document Records directly. Use an OR number to view a receipt. If receipt retrieval fails, Try again fetches the same receipt. It does not submit another payment. |
| Screenshots | Use fictional records. Capture the phone menu, labeled pickup date and queue number, desktop queue, admin System Settings and Document Records, receipt retry and A4 preview. Avoid personal information. |
| Usability requirements | Below 1200 CSS pixels staff and admin tables show labeled records. Include keyboard navigation, visible focus, settings form wrapping, long text and short-screen sign-out in acceptance criteria. |
| Print instructions | Preview on A4 with browser headers and footers disabled. Long entries can use tighter certificate spacing. Check the signature, fee and seal notice before issuing. |
| System design | Existing permissions, ERD, API, payment storage and queue numbering remain unchanged. Add the admin shortcut to navigation diagrams and the receipt retry branch to the user flow. |

## Regression evidence, 16 December 2026

- The pre-change backup passed a 13-table restore check. Seven database integrity queries returned zero exceptions before and after deployment.
- 25 server tests, 10 isolated database tests and 3 client tests passed.
- Chrome ran 17 role and route combinations at 320×568, 360×740, 768×1024, 1024×600, 1280×720 and 1366×768. All 102 checks passed. The browser used synthetic API responses. Separate database tests exercised real API behavior against isolated data.
- Staff and admin receipt tests simulated a failed read followed by a successful retry. Four one-page A4 PDFs included both receipts and standard and extended-purpose certificates. Text extraction confirmed amounts, processor, signature and footer content as applicable.
- Local and public home pages served the tested build. The JavaScript bundle and document list returned HTTP 200 at both addresses.

## Repeating the browser checks

From client-vue with dependencies installed and desktop Chrome available, run npm run build and then node tests/layout.browser.js. The test reads dist by default. Set PRINT_TEST_DIR to an existing local directory to retain synthetic PDFs for inspection.

These are automated regression results. Record human acceptance separately. Physical printers, hardware touch input and other browser engines were outside this run.
