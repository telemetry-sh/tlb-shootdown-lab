/*
 * Deterministic TLB invalidation model for the AArch64 ABI.
 *
 * void tlb_model(const uint64_t inputs[8], uint64_t outputs[12])
 *
 * The model intentionally uses integer arithmetic so the same scenario has
 * bit-for-bit identical output on AArch64 and x86-64.
 */

.text
.p2align 2
#ifdef __APPLE__
.globl _tlb_model
_tlb_model:
#else
.globl tlb_model
.type tlb_model, %function
tlb_model:
#endif
    stp x19, x20, [sp, #-16]!
    stp x21, x22, [sp, #-16]!
    stp x23, x24, [sp, #-16]!
    stp x25, x26, [sp, #-16]!
    stp x27, x28, [sp, #-16]!

    ldr x19, [x0, #0]       // cores
    ldr x3,  [x0, #8]       // mapping changes / second
    ldr x4,  [x0, #16]      // pages / change
    ldr x5,  [x0, #24]      // observation seconds
    ldr x6,  [x0, #32]      // base request latency
    ldr x7,  [x0, #40]      // requests / second
    ldr x8,  [x0, #48]      // batch window milliseconds
    ldr x9,  [x0, #56]      // strategy

    mul x20, x3, x5         // total mapping changes
    mul x21, x20, x4        // total pages touched
    mul x22, x7, x5         // total requests

    mov x23, x19            // active CPUs default to every CPU
    mov x24, x21            // rounds default to one per page
    mov x25, xzr            // collateral translations
    mov x26, xzr            // stale translation window
    mov x27, xzr            // duplicated mapping memory (KiB)
    lsr x28, x21, #2        // refill work for precise invalidation

    cbz x9, .Lprecise
    cmp x9, #1
    b.eq .Lfull
    cmp x9, #2
    b.eq .Lbatch
    b .Lisolate

.Lprecise:
    lsr x10, x19, #3
    add x10, x10, #2        // rendezvous cost: 2 + cores / 8
    b .Lcommon

.Lfull:
    mov x24, x20            // one full flush per mapping mutation
    mul x25, x24, x19
    lsl x25, x25, #6        // 64 unrelated translations per CPU
    lsr x28, x25, #3        // refill work from collateral damage
    mov x11, #6
    udiv x10, x19, x11
    add x10, x10, #3        // rendezvous cost: 3 + cores / 6
    b .Lcommon

.Lbatch:
    mov x11, #1000
    mul x12, x5, x11        // observation window in milliseconds
    add x12, x12, x8
    sub x12, x12, #1
    udiv x24, x12, x8       // ceil(window_ms / batch_ms)
    cmp x24, x20
    csel x24, x20, x24, hi  // cannot exceed mutation count
    mov x11, #6
    udiv x28, x21, x11
    mov x12, #1000
    mul x26, x8, x12        // maximum stale window in microseconds
    udiv x10, x19, x11
    add x10, x10, #4        // larger range-flush rendezvous
    b .Lcommon

.Lisolate:
    lsr x23, x19, #2        // mapping only ran on one worker cohort
    cmp x23, #0
    mov x11, #1
    csel x23, x11, x23, eq
    mov x24, x20
    mov x11, #5
    udiv x28, x21, x11
    mul x27, x23, x4
    lsl x27, x27, #2        // duplicated worker-local mappings in KiB
    mov x11, #6
    udiv x10, x23, x11
    add x10, x10, #2

.Lcommon:
    sub x11, x23, #1
    mul x12, x24, x11       // remote IPIs
    mul x13, x24, x10       // shootdown wall stall (microseconds)
    mul x14, x13, x23       // aggregate remote CPU stall

    str x24, [x1, #0]
    str x23, [x1, #8]
    str x12, [x1, #16]
    str x21, [x1, #24]
    str x25, [x1, #32]
    str x13, [x1, #40]
    str x14, [x1, #48]
    str x28, [x1, #56]
    str x26, [x1, #64]
    str x27, [x1, #72]
    str x22, [x1, #80]
    str x6,  [x1, #88]

    ldp x27, x28, [sp], #16
    ldp x25, x26, [sp], #16
    ldp x23, x24, [sp], #16
    ldp x21, x22, [sp], #16
    ldp x19, x20, [sp], #16
    ret

#ifndef __APPLE__
.size tlb_model, .-tlb_model
#endif
