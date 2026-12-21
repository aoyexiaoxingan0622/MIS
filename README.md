# MIS Sales System

A local sales reporting app based on the downloaded New Sales Data workbook.

## Live site

https://aoyexiaoxingan0622.github.io/MIS/

## Open

Open the live site to see the published New Sales Data dashboard. The dashboard loads its public dataset in your browser. You can select **Load workbook** to replace it with another Excel or CSV file; that replacement file is read locally and is not uploaded. The spreadsheet parsing library is loaded from jsDelivr.

## Features

- Overview of sales, profit, profit margin, order quantity, and distinct orders
- Filters for year, category, division, and quarter
- Sales, profit, or order quantity trend chart
- Category sales mix, top products, and yearly totals
- Searchable order-line and product views
- Export currently filtered rows to CSV
- Import a new .xlsx or .csv locally in your browser (internet connection required for the spreadsheet reader)
- Floating sales assistant for questions about current filters, years, categories, products, regions, profit, quantity, and customer segments (local rules by default; optional DeepSeek backend below)
- Report-backed answers for division profit, quarterly order counts, division/district sales, and product-group comparisons, with PDF page references
- Chat questions and answers are saved in this browser and can be downloaded as a text transcript
- Optional dark theme

Money is displayed in MYR. Profit is the source workbook's Profit field. Order quantity totals units across order lines. Order count is distinct Order ID.

## Public data

The dashboard dataset is published in this public repository so the live system can load it automatically. It contains 8,399 sales order lines from 2020–2023, including order IDs, dates, product/category details, customer segment, district/division, quantities, sales, discounts, profit, and shipping information. Do not use this public version if those records should remain confidential. Additional workbooks selected in the dashboard are processed in the browser and are not uploaded.

`public-evidence.json` contains aggregate results checked through WrenAI against the original workbook and page/section references from the sales report. It contains no customer names or report text. The original Excel workbook, PDF report, local WrenAI database, and API keys are not published. GitHub Pages serves static files, so its chatbot uses these prepared figures instead of running WrenAI or the local PDF search on GitHub. The report references identify the source section; the PDF itself is available only on the owner's laptop.

## Optional DeepSeek connection

In the chatbot, choose **Connect DeepSeek** and enter your own DeepSeek API key. Select **Remember key in this browser** to save it in this site's browser storage and reuse it after reloads. Use **Forget key** to remove it. Use browser storage only on a device you trust. The browser sends AI requests directly to DeepSeek over HTTPS. These requests include the question, recent chat turns, and aggregate dashboard summaries. API usage draws on the key owner's DeepSeek balance.
