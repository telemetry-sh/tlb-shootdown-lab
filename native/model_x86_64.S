/*
 * Deterministic TLB invalidation model for the System V x86-64 ABI.
 *
 * void tlb_model(const uint64_t inputs[8], uint64_t outputs[12])
 */

.text
.p2align 4
#ifdef __APPLE__
.globl _tlb_model
_tlb_model:
#else
.globl tlb_model
.type tlb_model, @function
tlb_model:
#endif
    pushq %rbp
    movq %rsp, %rbp
    pushq %rbx
    pushq %r12
    pushq %r13
    pushq %r14
    pushq %r15
    subq $80, %rsp

    movq %rsi, -48(%rbp)    // output pointer
    movq 0(%rdi), %r8
    movq %r8, -56(%rbp)     // cores
    movq 16(%rdi), %r10
    movq %r10, -64(%rbp)    // pages / change
    movq 24(%rdi), %r11
    movq %r11, -72(%rbp)    // observation seconds
    movq 48(%rdi), %r14
    movq %r14, -80(%rbp)    // batch milliseconds
    movq 32(%rdi), %r12
    movq %r12, -112(%rbp)   // base latency
    movq 56(%rdi), %r15
    movq %r15, -120(%rbp)   // strategy

    movq 8(%rdi), %rbx
    imulq %r11, %rbx
    movq %rbx, -88(%rbp)    // total mapping changes
    movq %rbx, %rax
    imulq %r10, %rax
    movq %rax, -96(%rbp)    // total pages touched
    movq 40(%rdi), %rax
    imulq %r11, %rax
    movq %rax, -104(%rbp)   // total requests

    movq -56(%rbp), %r8     // active CPUs
    movq -96(%rbp), %r9     // rounds
    xorq %r10, %r10         // collateral translations
    xorq %r11, %r11         // stale window
    xorq %r12, %r12         // duplicated mapping KiB
    movq -96(%rbp), %r13
    shrq $2, %r13           // refill work

    movq -120(%rbp), %rax
    testq %rax, %rax
    jz .Lx_precise
    cmpq $1, %rax
    je .Lx_full
    cmpq $2, %rax
    je .Lx_batch
    jmp .Lx_isolate

.Lx_precise:
    movq -56(%rbp), %r14
    shrq $3, %r14
    addq $2, %r14
    jmp .Lx_common

.Lx_full:
    movq -88(%rbp), %r9
    movq %r9, %r10
    imulq -56(%rbp), %r10
    shlq $6, %r10
    movq %r10, %r13
    shrq $3, %r13
    movq -56(%rbp), %rax
    xorq %rdx, %rdx
    movq $6, %rcx
    divq %rcx
    leaq 3(%rax), %r14
    jmp .Lx_common

.Lx_batch:
    movq -72(%rbp), %rax
    imulq $1000, %rax
    addq -80(%rbp), %rax
    decq %rax
    xorq %rdx, %rdx
    divq -80(%rbp)
    movq %rax, %r9
    movq -88(%rbp), %rax
    cmpq %rax, %r9
    jbe .Lx_batch_clamped
    movq %rax, %r9
.Lx_batch_clamped:
    movq -96(%rbp), %rax
    xorq %rdx, %rdx
    movq $6, %rcx
    divq %rcx
    movq %rax, %r13
    movq -80(%rbp), %r11
    imulq $1000, %r11
    movq -56(%rbp), %rax
    xorq %rdx, %rdx
    divq %rcx
    leaq 4(%rax), %r14
    jmp .Lx_common

.Lx_isolate:
    movq -56(%rbp), %r8
    shrq $2, %r8
    jnz .Lx_isolate_nonzero
    movq $1, %r8
.Lx_isolate_nonzero:
    movq -88(%rbp), %r9
    movq -96(%rbp), %rax
    xorq %rdx, %rdx
    movq $5, %rcx
    divq %rcx
    movq %rax, %r13
    movq %r8, %r12
    imulq -64(%rbp), %r12
    shlq $2, %r12
    movq %r8, %rax
    xorq %rdx, %rdx
    movq $6, %rcx
    divq %rcx
    leaq 2(%rax), %r14

.Lx_common:
    movq -48(%rbp), %r15
    movq %r9, 0(%r15)
    movq %r8, 8(%r15)
    movq %r8, %rax
    decq %rax
    imulq %r9, %rax
    movq %rax, 16(%r15)
    movq -96(%rbp), %rax
    movq %rax, 24(%r15)
    movq %r10, 32(%r15)
    movq %r9, %rax
    imulq %r14, %rax
    movq %rax, 40(%r15)
    imulq %r8, %rax
    movq %rax, 48(%r15)
    movq %r13, 56(%r15)
    movq %r11, 64(%r15)
    movq %r12, 72(%r15)
    movq -104(%rbp), %rax
    movq %rax, 80(%r15)
    movq -112(%rbp), %rax
    movq %rax, 88(%r15)

    addq $80, %rsp
    popq %r15
    popq %r14
    popq %r13
    popq %r12
    popq %rbx
    popq %rbp
    ret

#ifndef __APPLE__
.size tlb_model, .-tlb_model
#endif
