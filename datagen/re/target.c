#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static const char *BANNER = "LICENSE CHECK v2.3 // build 7731";
static const char *ERR_FORMAT = "error: key must be XXXX-XXXX-XXXX-XXXX";
static const char *ERR_CHECKSUM = "error: checksum mismatch";
static const char *ERR_EXPIRED = "error: license expired";
static const char *OK = "license ok: tier %s, seats %u";
static const char *TIERS[] = {"basic", "pro", "studio", "site"};

static const uint8_t SBOX[16] = {0x6, 0x4, 0xc, 0x5, 0x0, 0x7, 0x2, 0xe, 0x1, 0xf, 0x3, 0xd, 0x8, 0xa, 0x9, 0xb};

enum op { OP_PUSH, OP_XOR, OP_ROL, OP_ADD, OP_MUL, OP_SBOX, OP_HALT };

struct vm {
  uint32_t stack[16];
  int sp;
  uint32_t acc;
};

static const uint8_t PROGRAM[] = {
    OP_PUSH, 0x9e, OP_XOR, OP_ROL, 5, OP_SBOX, OP_PUSH, 0x37, OP_MUL, OP_ADD, OP_ROL, 11, OP_SBOX, OP_HALT,
};

__attribute__((noinline)) static uint32_t rol32(uint32_t x, unsigned r) { return (x << (r & 31)) | (x >> ((32 - r) & 31)); }

__attribute__((noinline)) static uint32_t sbox32(uint32_t x) {
  uint32_t y = 0;
  for (int i = 0; i < 8; i++) y |= (uint32_t)SBOX[(x >> (4 * i)) & 0xf] << (4 * i);
  return y;
}

__attribute__((noinline)) static uint32_t run_vm(struct vm *m, uint32_t input) {
  m->sp = 0;
  m->acc = input;
  for (size_t pc = 0; pc < sizeof(PROGRAM);) {
    switch (PROGRAM[pc++]) {
      case OP_PUSH: m->stack[m->sp++ & 15] = PROGRAM[pc++]; break;
      case OP_XOR: m->acc ^= m->stack[--m->sp & 15] * 0x01010101u; break;
      case OP_ROL: m->acc = rol32(m->acc, PROGRAM[pc++]); break;
      case OP_ADD: m->acc += 0x7f4a7c15u; break;
      case OP_MUL: m->acc *= m->stack[--m->sp & 15] | 1; break;
      case OP_SBOX: m->acc = sbox32(m->acc); break;
      case OP_HALT: return m->acc;
      default: abort();
    }
  }
  return m->acc;
}

__attribute__((noinline)) static int parse_group(const char *s, uint32_t *out) {
  uint32_t v = 0;
  for (int i = 0; i < 4; i++) {
    char c = s[i];
    if (c >= '0' && c <= '9') v = v * 36 + (uint32_t)(c - '0');
    else if (c >= 'A' && c <= 'Z') v = v * 36 + (uint32_t)(c - 'A' + 10);
    else return -1;
  }
  *out = v;
  return 0;
}

__attribute__((noinline)) static uint32_t fnv1a(const uint32_t *g, int n) {
  uint32_t h = 0x811c9dc5u;
  for (int i = 0; i < n; i++)
    for (int b = 0; b < 4; b++) h = (h ^ ((g[i] >> (8 * b)) & 0xff)) * 0x01000193u;
  return h;
}

__attribute__((noinline)) static int check_key(const char *key, unsigned *tier, unsigned *seats, unsigned *expiry) {
  if (strlen(key) != 19) return 1;
  for (int i = 4; i < 19; i += 5)
    if (key[i] != '-') return 1;
  uint32_t g[4];
  for (int i = 0; i < 4; i++)
    if (parse_group(key + 5 * i, &g[i])) return 1;
  struct vm m;
  uint32_t mixed = run_vm(&m, fnv1a(g, 3));
  if ((mixed & 0xffff) != (g[3] & 0xffff) % 1679616u) return 2;
  *tier = g[0] % 4;
  *seats = 1 + (g[1] % 250);
  *expiry = 2020 + (g[2] % 16);
  return 0;
}

int main(int argc, char **argv) {
  puts(BANNER);
  if (argc < 2) {
    puts(ERR_FORMAT);
    return 64;
  }
  unsigned tier, seats, expiry;
  int rc = check_key(argv[1], &tier, &seats, &expiry);
  if (rc == 1) {
    puts(ERR_FORMAT);
    return 65;
  }
  if (rc == 2) {
    puts(ERR_CHECKSUM);
    return 66;
  }
  if (expiry < 2026) {
    puts(ERR_EXPIRED);
    return 67;
  }
  printf(OK, TIERS[tier], seats);
  putchar('\n');
  return 0;
}
