# MIS Sales System

A local sales reporting app based on the downloaded New Sales Data workbook.

## Live site

https://aoyexiaoxingan0622.github.io/MIS/

## Open

Open the live site or `index.html` in a modern browser, then select **Load workbook** and choose your New Sales Data Excel or CSV file. The dashboard runs in your browser and the selected workbook is not uploaded. The spreadsheet parsing library is loaded from jsDelivr.

## Features

- Overview of sales, profit, profit margin, order quantity, and distinct orders
- Filters for year, category, division, and quarter
- Sales, profit, or order quantity trend chart
- Category sales mix, top products, and yearly totals
- Searchable order-line and product views
- Export currently filtered rows to CSV
- Import a new .xlsx or .csv locally in your browser (internet connection required for the spreadsheet reader)
- Optional dark theme

Money is displayed in MYR. Profit is the source workbook's Profit field. Order quantity totals units across order lines. Order count is distinct Order ID.

## Data privacy

The original sales dataset is kept out of the public repository. Each browser session starts without data. Imported files are read in your browser and are not uploaded by this app. Loading a workbook replaces the in-memory dataset for this browser session.
