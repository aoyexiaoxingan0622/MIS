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
- Chat questions and answers are saved in this browser and can be downloaded as a text transcript
- Optional dark theme

Money is displayed in MYR. Profit is the source workbook's Profit field. Order quantity totals units across order lines. Order count is distinct Order ID.

## Public data

The dashboard dataset is published in this public repository so the live system can load it automatically. It contains 8,399 sales order lines from 2020–2023, including order IDs, dates, product/category details, customer segment, district/division, quantities, sales, discounts, profit, and shipping information. Do not use this public version if those records should remain confidential. Additional workbooks selected in the dashboard are processed in the browser and are not uploaded.

## Optional DeepSeek chatbot backend

`deepseek-worker.js` is a Cloudflare Worker backend for the DeepSeek chat completions API, using the current `deepseek-flash` model. Deploy it with Wrangler, then set `window.MIS_AI_ENDPOINT` in `index.html` to the Worker URL. The Worker allows the GitHub Pages origin and has an approximate limit of 20 requests per minute per IP. In the chatbot, choose **Connect DeepSeek** and enter a DeepSeek API key. The key stays in JavaScript memory for that tab, is sent over HTTPS to the Worker for each request, and is not saved to local storage or the repository. Reloading clears it. Chat messages, recent conversation turns, and aggregate summaries for the active dashboard filters are sent to DeepSeek; raw order lines are not. API use follows the DeepSeek account's balance and pricing.
