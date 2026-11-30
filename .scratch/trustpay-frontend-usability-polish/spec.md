# TrustPay AI — Frontend Usability Polish

**Status:** ready-for-agent

## Problem Statement

Người dùng quản lý nhiều giao dịch cần đi thẳng tới một trang trong Sổ giao dịch, nhận biết danh mục nhất quán giữa Dashboard và danh sách giao dịch, và xóa đúng các mục trong lịch sử quét. Hiện thao tác phân trang chỉ đi từng trang; màu danh mục trong bảng giao dịch chưa khớp với Dashboard; nút xóa lịch sử quét xóa toàn bộ nhưng vẫn để nội dung và báo cáo đang xem trên màn hình, nên người dùng có thể quét lại và lưu lại nội dung đó.

## Solution

Tinh chỉnh ba luồng Frontend hiện có:

- Giữ bảng Chi tiết theo danh mục cạnh biểu đồ làm chú thích cố định, thể hiện tên danh mục, tổng tiền và tỷ lệ; không gắn nhãn số trực tiếp lên từng lát biểu đồ.
- Thêm ô nhập số trang giữa các nút Trước và Sau. Chỉ chuyển trang khi người dùng nhấn Enter hoặc rời ô với số nguyên hợp lệ; giữ cụm phân trang cùng hàng và không tải dữ liệu theo từng phím.
- Thêm chế độ chọn một hoặc nhiều mục trong lịch sử quét để xóa đúng lựa chọn. Xóa các mục đã chọn ngay sau thao tác; xóa tất cả là thao tác riêng có xác nhận. Nếu xóa kết quả đang mở thì xóa cả nội dung nhập và báo cáo; nếu xóa mục khác thì giữ màn hình hiện tại.
- Dùng ánh xạ màu danh mục ổn định theo mã danh mục trên biểu đồ, phần chi tiết Dashboard và nhãn trong Sổ giao dịch. Giữ palette Dashboard hiện tại; gán màu cho danh mục chi tiêu theo thứ tự khai báo trong seed, giữ Thu nhập màu xanh lá và Chưa phân loại màu xám trung tính.

## User Stories

1. As a user reviewing spending, I want each expense category to have a visible name, total amount, and share of spending beside the chart, so that I can understand the breakdown without hovering over every slice.
2. As a user reading the spending chart, I want the existing category detail list to serve as its always-visible legend, so that the chart remains readable without text crowding small slices.
3. As a user comparing the chart and its detail list, I want each category to use the same color in both places, so that I can match a slice to its amount quickly.
4. As a user reviewing transactions, I want a category badge to use the same color as that category on the Dashboard, so that the category has a consistent visual identity across the app.
5. As a user whose spending mix changes over time, I want a category to keep its assigned color when its spending rank changes, so that color continues to identify the category.
6. As a user reviewing an income transaction, I want the Income category to retain a green badge, so that income remains easy to distinguish.
7. As a user reviewing an uncategorized transaction, I want it to remain visually neutral, so that it is not confused with a named spending category.
8. As a user with many transactions, I want to enter a page number between the previous and next controls, so that I can open a distant page without clicking through each page.
9. As a user entering a page number, I want navigation to occur only after I commit a valid integer, so that typing a multi-digit page does not trigger several requests.
10. As a user entering an invalid, fractional, blank, or out-of-range page number, I want the field to return to the current page without changing the transaction list, so that pagination stays on a valid page.
11. As a user moving through transaction pages, I want the current page and total page count to remain visible with the navigation controls, so that I know where I am in the ledger.
12. As a user navigating with the previous and next controls, I want those controls to keep working at the first and last page boundaries, so that I can browse without entering a page number.
13. As a user reviewing recent risk scans, I want to enter a selection mode and choose one or more history items, so that I can remove only the entries I intend to delete.
14. As a user deleting selected scan history, I want only the selected entries to be removed, so that unrelated history remains available.
15. As a user deleting a history item other than the one currently shown, I want the current input and report to remain visible, so that I do not lose the result I am reviewing.
16. As a user deleting the history item currently shown, I want its input and report cleared with the entry, so that stale content is not mistaken for a saved history item or accidentally scanned again.
17. As a user clearing all scan history, I want a confirmation before deletion, so that one click cannot unexpectedly erase every recent scan.
18. As a user confirming deletion of all scan history, I want the history list, input, and displayed report cleared together, so that the screen accurately reflects the empty history.
19. As a user navigating these controls by keyboard or assistive technology, I want the page input, selection controls, and confirmation actions to have clear labels and usable focus behavior, so that the interactions remain accessible.

## Implementation Decisions

- Modify the existing Dashboard, Transactions, and Scanner workspaces; keep the feature in the client-side presentation layer.
- Keep the current page size, transaction filters, and server pagination contract. Add a page-number input to the existing pagination controls. Maintain a draft value while typing and commit only on Enter or blur when the value is an integer from 1 through the current total page count. Invalid values revert to the current page and do not request another page.
- Keep the transaction count and page summary visible beside the pagination controls. Keep the previous/input/next control group on one line; allow the summary to move above the controls on narrow screens if needed to prevent overflow.
- Limit scan-history selection to the recent history already stored in the browser. Do not add per-row trash buttons. Provide a selection mode, a delete-selected action, and a separate delete-all action with confirmation.
- When a selected deletion includes the history item whose content and result are currently displayed, clear both the input and report. Deleting other entries preserves the current view. Confirming delete-all clears the stored history, input, and report.
- Use one shared frontend category-color mapping keyed by category slug for the Dashboard chart, the category detail list, and transaction badges. Preserve the existing Dashboard palette and assign spending-category colors in the existing seeded category order. Income remains green; uncategorized entries remain neutral gray.
- Do not change backend routes, API contracts, database schema, scan history persistence scope, or the transaction page size.

## Testing Decisions

- Use the existing `tsx --test` runner for the approved pure-logic seam: stable category color lookup, page input validation, and scan-history selection/deletion outcomes. These tests do not introduce a UI test framework.
- Extend the existing End-to-End, Responsive Mobile & Build Gate checklist in issue 08 as the browser QA seam. Verify behavior through the user-facing Dashboard, Transactions, and Scanner routes on desktop and mobile.
- A good test asserts visible user behavior and resulting navigation or saved-history behavior. It should not assert React state, component internals, or styling class names.
- Verify that the Dashboard detail list shows category, amount, and percentage and that its color keys match the chart. Verify the same category colors in the transaction table and confirm colors remain stable when category totals change rank.
- Verify page jumps by Enter and blur, valid and invalid input, first/last page controls, unchanged filters, and the page summary. Confirm typing does not request each intermediate page.
- Verify selecting one and multiple history entries, deleting only selected entries, preserving the current report when another item is deleted, clearing the current input/report when its history is deleted, and confirming or canceling delete-all.
- The repository has a TypeScript runner for pure client-logic tests but no installed UI or browser test runner; this spec does not introduce a new test framework. Browser checks remain manual checklist items in issue 08.
- Run the existing project quality gates for typecheck, lint, client tests, and production build as part of implementation review.

## Out of Scope

- Backend or database changes, server-side scan-history storage, and new API endpoints.
- Per-row delete icons in the scan-history list.
- Numeric labels printed directly on the donut slices.
- Changing transaction filters, page size, category assignment logic, or Dashboard aggregation.
- Image upload, OCR, scan-engine changes, or other cross-cutting scan features.
- User-configurable category colors or a new color-picker interface.

## Further Notes

- This spec supplements the existing TrustPay Frontend Specification and is limited to the agreed Frontend feedback.
- The scan-history controls apply to the recent entries already available in the current browser-local history.
- The approved verification seams are the existing `tsx --test` runner for pure behaviors and the browser QA checklist in issue 08 for integrated UI behavior; no new test framework is required.
