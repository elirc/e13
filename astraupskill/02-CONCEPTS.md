# Concepts

## Fulfillment and refunds are graph operations

At source level, fulfillment is a graph operation: an order line points to a variant and reservation while the order carries channel and warehouse context. Validating only quantity misses wrong-order and wrong-warehouse input. Refund is also a graph operation: a payment transaction belongs to a payment and carries operation kind and minor-unit amount. A global key match is insufficient because a capture key must not replay a refund, and a refund key for one payment must not succeed against another. The current remaining balance is already reduced by historical refunds, so 100→40→60 is valid without floating point arithmetic. Reads that decide writes should use the existing transaction client. Audit and webhook intent rows commit with the domain change; delivery may happen later. This separation lets a retry return a durable receipt even when a provider or worker is unavailable.

## Money is integers

Money uses minor-unit integers so a refund of 40 from 100 leaves exactly 60. Safe-integer validation keeps JavaScript values representable in the database. A candidate is built from normalized inputs and relation checks before persistence. If a command publishes an event or audit row before its payment or stock update commits, a client can observe state that never became durable. If it accepts an unknown relation or silently defaults an omitted value, later retries cannot be trusted. Review the complete sequence: input, normalization, authorization, state-machine check, transaction reads, transaction writes, and persisted response. This sequence applies to fulfillment, refund, checkout, and webhook processing and generalizes to other CRUD services.

## The command boundary

The command boundary is the most important concept in this project. Transactions provide atomicity only for work using their transaction client. A validation error before the transaction therefore guarantees no audit, event, inventory, or reservation rows were written. A receipt should come from the persisted winner, never synthetic success after a failed save. Idempotency is semantic: the same key and identity may return its prior receipt, while the same key with a different amount or operation must fail. Order state is a state machine; canceled and completed orders are distinct from unfulfilled orders. Tests need valid partial and full transitions plus invalid transitions that preserve state. These concepts generalize to any command combining authorization, inventory, payment, and asynchronous notification.

## Why duplicate lines are dangerous

An order command has two responsibilities: establish a valid candidate and commit related state atomically. Duplicate fulfillment lines are dangerous because validating each row against one original reservation can consume the same quantity twice. Rejecting duplicates is a clear contract. Quantities must be positive safe integers because they become database counts.

## Idempotency is semantic, not syntactic

Refund arithmetic is integer arithmetic. If captured balance is 100, refunding 40 leaves 60; the next valid refund is 60, not a comparison against historical 40 plus 60. Idempotency keys turn retries into reads of a prior result. The key must be bound to payment, operation kind, and amount so a reused key cannot authorize a different command.
