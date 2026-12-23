---
'@carlinacms/module-booking': patch
---

A guest can no longer be locked out of a payment for up to 24 hours by a brief
database failure. When the check for an earlier commit fails, the Booking
payment start and the payment details step release their claim, so the same
submission may run again. When a payment step was committed but its claim could
not be completed, submitting the form again leads to the payment instead of
answering that the submission is still being processed. The booking forms no
longer offer the key of a claim that could not be released.

Migration: None.
