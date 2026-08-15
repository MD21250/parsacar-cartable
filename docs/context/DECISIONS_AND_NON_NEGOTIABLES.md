# Decisions and Non-Negotiables

این فایل خلاصه تصمیم‌هایی است که Agent جدید نباید بدون بحث Product/Architecture آنها را تغییر دهد.

1. Repository و `main` مرجع فنی جاری‌اند؛ Chat/ZIP قدیمی Source of Truth نیست.
2. Production D1 reset/delete/recreate/replace ممنوع.
3. قبل از Production migration، Backup کامل و Verify مستقل الزامی است.
4. Full restore فقط Disaster Recovery؛ cleanup معمولی باید selective باشد.
5. `vehicle != plate`.
6. Vehicle Asset هویت پایدار دارد و VIN کامل External identity اصلی است.
7. 9 کاراکتر آخر VIN Short reference است، نه guarantee یکتایی قطعی.
8. Plate و staff alias تاریخ اعتبار دارند.
9. یک Plate می‌تواند در زمان‌های مختلف روی خودروهای مختلف باشد.
10. یک Vehicle می‌تواند چند Ownership Cycle و چند خرید/فروش داشته باشد.
11. P&L هر Cycle از Cycleهای دیگر جداست؛ Lifetime history تجمیعی ولی اقتصاد دوره‌ای مستقل است.
12. Ambiguous vehicle/party/data Auto-merge نمی‌شود.
13. Business workflow نباید به اسم افراد Hard-code شود؛ Position/Role/Capability ملاک است.
14. خروج کارمند تاریخچه را تغییر نمی‌دهد؛ فقط مسئولیت باز/آینده Reassign می‌شود.
15. هر مشتری آینده Deployment مستقل با D1/R2/Domain/Secrets جدا دارد؛ Shared tenant DB هدف نیست.
16. یک Codebase مشترک باید با Configuration برای مشتری دیگر قابل Provision باشد.
17. Bank evidence مرجع وقوع واقعی پول است؛ Contract/Voice/Form/Note به‌تنهایی پرداخت قطعی نیست.
18. Internal transfer درآمد/هزینه نیست.
19. AI/Voice Proposal است تا Human مجاز تأیید کند.
20. Creator، Performer، Payer، Approver، Assignee و Counterparty یکی فرض نمی‌شوند.
21. هر مصرف Inventory باید provenance معتبر داشته باشد.
22. فرم‌ها نباید جزیره داده یا آرشیو Payload عمومی بدون Domain effect باشند.
23. داده مرجع تا حد ممکن با Searchable Select و Stable ID انتخاب می‌شود؛ Free text فقط برای توضیح باز.
24. Search و Reporting Source of Truth نیستند؛ Read Model قابل rebuild هستند.
25. Search/Report/Autocomplete/Export/AI هم باید RBAC را server-side رعایت کنند.
26. UI فارسی/RTL است.
27. Dashboard باید خلوت، تصمیم‌محور و scalable باشد؛ لیست‌های بی‌نهایت Card-based پذیرفته نیستند.
28. Implementation jargon مثل «فایل مادر» در UI کسب‌وکار نشت نکند.
29. Partnership متعلق به Ownership Cycle است، نه Vehicle lifetime.
30. Partner percentages نسخه Approved باید دقیقاً 100% باشند.
31. Reject شراکت Vehicle را غیرفعال نمی‌کند، ولی Settlement وابسته را تا حل مشکل Block/Warning می‌کند.
32. Audit برای Mutationهای مهم عملیاتی/مالی الزامی است.
33. Retry/Double submit نباید Duplicate effect بسازد.
34. Current-state claims مثل version/SHA/production schema باید قبل از استفاده Verify شوند.
35. 144-day Production simulation تا کامل‌شدن Foundationهای P0، Ops diagnostics و Backup gate متوقف است.