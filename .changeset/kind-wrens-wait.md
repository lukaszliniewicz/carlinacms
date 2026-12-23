---
'@carlinacms/module-booking': patch
---

A brief database failure no longer costs a guest a started booking. A resume
lookup that cannot answer now keeps the resume cookie and is reported as
temporary: the booking page and the payment page answer 503, the booking
actions release the submission so it can run again (an offer no longer goes on
without releasing the previous dates), and the payment start asks the guest to
try again instead of refusing.
