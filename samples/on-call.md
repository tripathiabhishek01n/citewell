# On-call guide

Ferries sail early and late, so someone is always able to respond when the booking system has a problem. This guide is for engineers on the rota.

## The rota

Each shift lasts one week and starts on Wednesday at 11:00. There is a primary engineer and a secondary engineer. You will be on call about once every six weeks. New engineers shadow two shifts before they take one alone.

## Swapping a shift

You can swap with anyone who has finished shadowing. Agree it between yourselves, then update the rota at least 24 hours before the shift starts. If you cannot find a swap, the engineering manager will arrange cover.

## Response times

| Severity | Meaning | Respond within |
| --- | --- | --- |
| SEV1 | Nobody can book or board | 10 minutes |
| SEV2 | One operator or feature is down | 30 minutes |
| SEV3 | Degraded, with a workaround | Next working day |

If the primary engineer does not acknowledge a page within ten minutes, it goes to the secondary engineer. After another ten minutes it goes to the engineering manager.

## During an incident

Open an incident channel and say what you know, even if it is very little. For a SEV1, post an update every 20 minutes until service is back. Roll back first and investigate afterwards. You may roll back any release without asking for permission.

The customer desk writes to ferry operators, so engineers should not contact them directly.

## After an incident

Write a review within five working days of any SEV1 or SEV2. Reviews describe what happened and what we will change, and they do not name a person as the cause. Every action needs an owner and a date.

## Pay and rest

On-call engineers receive ₹9,000 for each week on the rota, plus ₹1,500 for every page answered between 22:00 and 06:00. If you are woken at night for more than an hour, start late the next day or take the morning off. You do not need to ask.

## Deploy freezes

We do not release on Fridays after 14:00. During the monsoon timetable change in June and the holiday peak from 18 December to 4 January, only fixes approved by the engineering manager go out.
