/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/verdict.json`.
 */
export type Verdict = {
  "address": "9RxHa1XRtmFbzRuZfdUUgisyDzkNayaqYKJXthdFJ2Po",
  "metadata": {
    "name": "verdict",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Created with Anchor"
  },
  "instructions": [
    {
      "name": "abortDispute",
      "discriminator": [
        80,
        152,
        238,
        116,
        83,
        148,
        180,
        8
      ],
      "accounts": [
        {
          "name": "cranker",
          "signer": true
        },
        {
          "name": "marketMeta",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  101,
                  116,
                  97
                ]
              },
              {
                "kind": "account",
                "path": "marketMeta.pmMarket",
                "account": "marketMeta"
              }
            ]
          }
        },
        {
          "name": "escrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "marketMeta"
              }
            ]
          }
        },
        {
          "name": "mint",
          "docs": [
            "Collateral mint: the abort penalties are burned."
          ],
          "writable": true
        },
        {
          "name": "proposerToken",
          "writable": true
        },
        {
          "name": "challengerToken",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "applyAttester",
      "discriminator": [
        221,
        73,
        124,
        208,
        242,
        24,
        28,
        96
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "pending",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  101,
                  110,
                  100,
                  105,
                  110,
                  103,
                  45,
                  97,
                  116,
                  116,
                  101,
                  115,
                  116,
                  101,
                  114
                ]
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "challenge",
      "discriminator": [
        16,
        107,
        14,
        39,
        244,
        150,
        81,
        187
      ],
      "accounts": [
        {
          "name": "challenger",
          "writable": true,
          "signer": true
        },
        {
          "name": "challengerJuror",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  106,
                  117,
                  114,
                  111,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "challenger"
              }
            ]
          }
        },
        {
          "name": "marketMeta",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  101,
                  116,
                  97
                ]
              },
              {
                "kind": "account",
                "path": "marketMeta.pmMarket",
                "account": "marketMeta"
              }
            ]
          }
        },
        {
          "name": "escrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "marketMeta"
              }
            ]
          }
        },
        {
          "name": "challengerToken",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "claimJurorReward",
      "discriminator": [
        220,
        82,
        126,
        176,
        119,
        103,
        33,
        25
      ],
      "accounts": [
        {
          "name": "voter",
          "signer": true
        },
        {
          "name": "marketMeta",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  101,
                  116,
                  97
                ]
              },
              {
                "kind": "account",
                "path": "marketMeta.pmMarket",
                "account": "marketMeta"
              }
            ]
          }
        },
        {
          "name": "vote",
          "writable": true
        },
        {
          "name": "escrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "marketMeta"
              }
            ]
          }
        },
        {
          "name": "voterToken",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "createMarket",
      "discriminator": [
        103,
        226,
        97,
        235,
        200,
        188,
        251,
        254
      ],
      "accounts": [
        {
          "name": "creator",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "authority",
          "docs": [
            "Data-less PDA, one per market: the pm-AMM `authority` of this market."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "pmMarket"
              }
            ]
          }
        },
        {
          "name": "feeAccount",
          "docs": [
            "Receives this market's pm-AMM creator fees (pm-AMM pays them to the authority's ATA)."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "authority"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "collateralMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "marketMeta",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  101,
                  116,
                  97
                ]
              },
              {
                "kind": "account",
                "path": "pmMarket"
              }
            ]
          }
        },
        {
          "name": "escrow",
          "docs": [
            "Holds bonds and the resolution bounty for this market."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "marketMeta"
              }
            ]
          }
        },
        {
          "name": "collateralMint"
        },
        {
          "name": "pmMarket",
          "writable": true
        },
        {
          "name": "yesMint",
          "writable": true
        },
        {
          "name": "noMint",
          "writable": true
        },
        {
          "name": "pmVault",
          "writable": true
        },
        {
          "name": "yesMetadata",
          "writable": true
        },
        {
          "name": "noMetadata",
          "writable": true
        },
        {
          "name": "tokenMetadataProgram",
          "address": "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s"
        },
        {
          "name": "pmAmmProgram",
          "address": "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        },
        {
          "name": "rent",
          "address": "SysvarRent111111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "marketId",
          "type": "u64"
        },
        {
          "name": "endTs",
          "type": "i64"
        },
        {
          "name": "question",
          "type": "string"
        },
        {
          "name": "rules",
          "type": "string"
        },
        {
          "name": "initialPriceBps",
          "type": "u16"
        },
        {
          "name": "fallback",
          "type": {
            "defined": {
              "name": "outcome"
            }
          }
        },
        {
          "name": "verifiedJurorsOnly",
          "type": "bool"
        }
      ]
    },
    {
      "name": "finalize",
      "discriminator": [
        171,
        61,
        218,
        56,
        127,
        115,
        12,
        217
      ],
      "accounts": [
        {
          "name": "cranker",
          "docs": [
            "Anyone can crank finalization."
          ],
          "signer": true
        },
        {
          "name": "marketMeta",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  101,
                  116,
                  97
                ]
              },
              {
                "kind": "account",
                "path": "marketMeta.pmMarket",
                "account": "marketMeta"
              }
            ]
          }
        },
        {
          "name": "escrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "marketMeta"
              }
            ]
          }
        },
        {
          "name": "winnerToken",
          "docs": [
            "Receives the winning party's bond payout plus the bounty. Must belong to the winner."
          ],
          "writable": true
        },
        {
          "name": "authority",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  117,
                  116,
                  104,
                  111,
                  114,
                  105,
                  116,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "marketMeta.pmMarket",
                "account": "marketMeta"
              }
            ]
          }
        },
        {
          "name": "feeAccount",
          "docs": [
            "This market's pm-AMM creator-fee account (authority's ATA), swept into the bounty."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "authority"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "escrow.mint",
                "account": "tokenAccount"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "pmMarket",
          "writable": true
        },
        {
          "name": "pmAmmProgram",
          "address": "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": []
    },
    {
      "name": "fundBounty",
      "discriminator": [
        36,
        148,
        139,
        239,
        172,
        37,
        58,
        255
      ],
      "accounts": [
        {
          "name": "funder",
          "signer": true
        },
        {
          "name": "marketMeta",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  101,
                  116,
                  97
                ]
              },
              {
                "kind": "account",
                "path": "marketMeta.pmMarket",
                "account": "marketMeta"
              }
            ]
          }
        },
        {
          "name": "escrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "marketMeta"
              }
            ]
          }
        },
        {
          "name": "funderToken",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "initializeConfig",
      "discriminator": [
        208,
        127,
        21,
        1,
        194,
        190,
        196,
        70
      ],
      "accounts": [
        {
          "name": "admin",
          "docs": [
            "Must be the program's upgrade authority, so nobody can front-run initialization."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "collateralMint"
        },
        {
          "name": "program",
          "address": "9RxHa1XRtmFbzRuZfdUUgisyDzkNayaqYKJXthdFJ2Po"
        },
        {
          "name": "programData"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "params",
          "type": {
            "defined": {
              "name": "configParams"
            }
          }
        }
      ]
    },
    {
      "name": "markVerified",
      "discriminator": [
        225,
        5,
        129,
        73,
        85,
        242,
        84,
        148
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "attester",
          "docs": [
            "Signs only when it checked a real World ID proof for this wallet (never in demo mode)."
          ],
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "juror",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  106,
                  117,
                  114,
                  111,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "juror.wallet",
                "account": "juror"
              }
            ]
          }
        },
        {
          "name": "verified",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  101,
                  114,
                  105,
                  102,
                  105,
                  101,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "juror.wallet",
                "account": "juror"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "propose",
      "discriminator": [
        93,
        253,
        82,
        168,
        118,
        33,
        102,
        90
      ],
      "accounts": [
        {
          "name": "proposer",
          "writable": true,
          "signer": true
        },
        {
          "name": "proposerJuror",
          "docs": [
            "Proposers must be verified humans (one juror wallet per human), so they",
            "can't also vote in their own dispute from a second wallet."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  106,
                  117,
                  114,
                  111,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "proposer"
              }
            ]
          }
        },
        {
          "name": "marketMeta",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  101,
                  116,
                  97
                ]
              },
              {
                "kind": "account",
                "path": "marketMeta.pmMarket",
                "account": "marketMeta"
              }
            ]
          }
        },
        {
          "name": "escrow",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  115,
                  99,
                  114,
                  111,
                  119
                ]
              },
              {
                "kind": "account",
                "path": "marketMeta"
              }
            ]
          }
        },
        {
          "name": "pmVault",
          "docs": [
            "pm-AMM collateral vault of this market, read to size the bond."
          ]
        },
        {
          "name": "proposerToken",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "outcome",
          "type": {
            "defined": {
              "name": "outcome"
            }
          }
        }
      ]
    },
    {
      "name": "proposeAttester",
      "discriminator": [
        222,
        133,
        171,
        195,
        68,
        148,
        238,
        79
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "pending",
          "docs": [
            "One pending change at a time: apply it before scheduling another."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  101,
                  110,
                  100,
                  105,
                  110,
                  103,
                  45,
                  97,
                  116,
                  116,
                  101,
                  115,
                  116,
                  101,
                  114
                ]
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "newAttester",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "registerJuror",
      "discriminator": [
        116,
        81,
        98,
        42,
        220,
        219,
        2,
        141
      ],
      "accounts": [
        {
          "name": "wallet",
          "writable": true,
          "signer": true
        },
        {
          "name": "attester",
          "docs": [
            "Backend key that verified the World ID proof for this wallet."
          ],
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "nullifier",
          "docs": [
            "One per human: `init` fails if this World ID nullifier was already used."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  110,
                  117,
                  108,
                  108,
                  105,
                  102,
                  105,
                  101,
                  114
                ]
              },
              {
                "kind": "arg",
                "path": "nullifierHash"
              }
            ]
          }
        },
        {
          "name": "juror",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  106,
                  117,
                  114,
                  111,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "wallet"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "nullifierHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        },
        {
          "name": "proof",
          "type": "bytes"
        }
      ]
    },
    {
      "name": "updateConfig",
      "discriminator": [
        29,
        158,
        252,
        191,
        10,
        83,
        219,
        99
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "params",
          "type": {
            "defined": {
              "name": "configParams"
            }
          }
        }
      ]
    },
    {
      "name": "vote",
      "discriminator": [
        227,
        110,
        155,
        23,
        136,
        126,
        172,
        25
      ],
      "accounts": [
        {
          "name": "voter",
          "writable": true,
          "signer": true
        },
        {
          "name": "juror",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  106,
                  117,
                  114,
                  111,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "voter"
              }
            ]
          }
        },
        {
          "name": "marketMeta",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  101,
                  116,
                  97
                ]
              },
              {
                "kind": "account",
                "path": "marketMeta.pmMarket",
                "account": "marketMeta"
              }
            ]
          }
        },
        {
          "name": "vote",
          "writable": true
        },
        {
          "name": "voterYesAta"
        },
        {
          "name": "voterNoAta"
        },
        {
          "name": "verified",
          "docs": [
            "verified jurors only."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  101,
                  114,
                  105,
                  102,
                  105,
                  101,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "voter"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "outcome",
          "type": {
            "defined": {
              "name": "outcome"
            }
          }
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "config",
      "discriminator": [
        155,
        12,
        170,
        224,
        30,
        250,
        204,
        130
      ]
    },
    {
      "name": "juror",
      "discriminator": [
        209,
        201,
        239,
        217,
        237,
        84,
        189,
        152
      ]
    },
    {
      "name": "marketMeta",
      "discriminator": [
        95,
        146,
        205,
        231,
        152,
        205,
        151,
        183
      ]
    },
    {
      "name": "nullifier",
      "discriminator": [
        18,
        56,
        142,
        165,
        181,
        158,
        187,
        133
      ]
    },
    {
      "name": "pendingAttester",
      "discriminator": [
        220,
        11,
        173,
        64,
        17,
        243,
        249,
        158
      ]
    },
    {
      "name": "verifiedHuman",
      "discriminator": [
        149,
        173,
        15,
        237,
        170,
        1,
        90,
        244
      ]
    },
    {
      "name": "vote",
      "discriminator": [
        96,
        91,
        104,
        57,
        145,
        35,
        172,
        155
      ]
    }
  ],
  "events": [
    {
      "name": "disputeAborted",
      "discriminator": [
        193,
        176,
        174,
        150,
        99,
        94,
        96,
        100
      ]
    },
    {
      "name": "jurorRegistered",
      "discriminator": [
        230,
        10,
        225,
        15,
        204,
        86,
        23,
        126
      ]
    },
    {
      "name": "marketResolved",
      "discriminator": [
        89,
        67,
        230,
        95,
        143,
        106,
        199,
        202
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "unauthorized",
      "msg": "Only the config admin can do this"
    },
    {
      "code": 6001,
      "name": "badAttester",
      "msg": "Attester signature does not match the configured attester"
    },
    {
      "code": 6002,
      "name": "marketTooShort",
      "msg": "Market must last more than 5 minutes"
    },
    {
      "code": 6003,
      "name": "invalidQuestion",
      "msg": "Question must be 1-64 bytes"
    },
    {
      "code": 6004,
      "name": "rulesTooLong",
      "msg": "Rules text too long"
    },
    {
      "code": 6005,
      "name": "invalidParams",
      "msg": "Parameter out of bounds"
    },
    {
      "code": 6006,
      "name": "badPmAmmAccount",
      "msg": "pm-AMM account does not match its expected address"
    },
    {
      "code": 6007,
      "name": "marketNotEnded",
      "msg": "Market has not ended yet"
    },
    {
      "code": 6008,
      "name": "wrongStatus",
      "msg": "Market is not in the expected state for this action"
    },
    {
      "code": 6009,
      "name": "challengeWindowClosed",
      "msg": "Challenge window is closed"
    },
    {
      "code": 6010,
      "name": "challengeWindowOpen",
      "msg": "Challenge window is still open"
    },
    {
      "code": 6011,
      "name": "selfChallenge",
      "msg": "Proposer cannot challenge their own proposal"
    },
    {
      "code": 6012,
      "name": "votingClosed",
      "msg": "Voting is closed"
    },
    {
      "code": 6013,
      "name": "votingOpen",
      "msg": "Voting is still open"
    },
    {
      "code": 6014,
      "name": "partyCannotVote",
      "msg": "Parties to the dispute cannot be jurors"
    },
    {
      "code": 6015,
      "name": "jurorHasPosition",
      "msg": "Jurors holding a position in this market cannot vote"
    },
    {
      "code": 6016,
      "name": "badJurorTokenAccount",
      "msg": "Token account address does not match the juror's associated account"
    },
    {
      "code": 6017,
      "name": "registeredTooLate",
      "msg": "Jurors must register before the outcome was proposed"
    },
    {
      "code": 6018,
      "name": "badTokenOwner",
      "msg": "Token account owner does not match"
    },
    {
      "code": 6019,
      "name": "notInMajority",
      "msg": "This vote did not side with the final outcome"
    },
    {
      "code": 6020,
      "name": "alreadyClaimed",
      "msg": "Reward already claimed"
    },
    {
      "code": 6021,
      "name": "noDecision",
      "msg": "Dispute has no decision yet: extend it with finalize or abort it"
    },
    {
      "code": 6022,
      "name": "cannotAbortYet",
      "msg": "Dispute can still be extended or decided"
    },
    {
      "code": 6023,
      "name": "notUpgradeAuthority",
      "msg": "Only the program upgrade authority can initialize the config"
    },
    {
      "code": 6024,
      "name": "proofTooLong",
      "msg": "Proof data too long"
    },
    {
      "code": 6025,
      "name": "mathOverflow",
      "msg": "Math overflow"
    },
    {
      "code": 6026,
      "name": "partyOfAbortedRound",
      "msg": "Parties to the dispute that was just aborted cannot propose the next answer"
    },
    {
      "code": 6027,
      "name": "fallbackDue",
      "msg": "Disputes on this market ended without a decision too many times: it settles to its fallback answer"
    },
    {
      "code": 6028,
      "name": "needsVerifiedJuror",
      "msg": "This market only accepts jurors whose World ID proof was verified, not demo jurors"
    },
    {
      "code": 6029,
      "name": "attesterChangeNeedsDelay",
      "msg": "The attester can't be changed here: schedule it with propose_attester"
    },
    {
      "code": 6030,
      "name": "attesterChangeNotDue",
      "msg": "The new attester is not effective yet"
    }
  ],
  "types": [
    {
      "name": "config",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "attester",
            "docs": [
              "Server key that co-signs juror registration after verifying a World ID proof."
            ],
            "type": "pubkey"
          },
          {
            "name": "collateralMint",
            "type": "pubkey"
          },
          {
            "name": "minBond",
            "docs": [
              "Bond = clamp(vault_balance * bond_bps / 10_000, min_bond, max_bond)."
            ],
            "type": "u64"
          },
          {
            "name": "maxBond",
            "type": "u64"
          },
          {
            "name": "bondBps",
            "type": "u16"
          },
          {
            "name": "livenessSecs",
            "type": "i64"
          },
          {
            "name": "voteSecs",
            "type": "i64"
          },
          {
            "name": "minVotes",
            "docs": [
              "Minimum number of votes for a dispute to be decided."
            ],
            "type": "u32"
          },
          {
            "name": "maxExtensions",
            "docs": [
              "How many times a dispute without a decision can be extended before it is aborted."
            ],
            "type": "u8"
          },
          {
            "name": "marketFundingLamports",
            "docs": [
              "Lamports the creator sends to the market's authority PDA to pay pm-AMM market rent."
            ],
            "type": "u64"
          },
          {
            "name": "marketCount",
            "type": "u64"
          },
          {
            "name": "jurorCount",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "configParams",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "attester",
            "type": "pubkey"
          },
          {
            "name": "minBond",
            "type": "u64"
          },
          {
            "name": "maxBond",
            "type": "u64"
          },
          {
            "name": "bondBps",
            "type": "u16"
          },
          {
            "name": "livenessSecs",
            "type": "i64"
          },
          {
            "name": "voteSecs",
            "type": "i64"
          },
          {
            "name": "minVotes",
            "type": "u32"
          },
          {
            "name": "maxExtensions",
            "type": "u8"
          },
          {
            "name": "marketFundingLamports",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "disputeAborted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "marketMeta",
            "type": "pubkey"
          },
          {
            "name": "round",
            "type": "u8"
          },
          {
            "name": "votesYes",
            "type": "u32"
          },
          {
            "name": "votesNo",
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "fallback",
      "docs": [
        "What a market settles to when its disputes keep ending without a decision, chosen by the",
        "creator before anyone trades. `Unset` is how markets created before this field read it (their",
        "spare bytes are zero): they keep the old behaviour of reopening after every aborted dispute."
      ],
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "unset"
          },
          {
            "name": "yes"
          },
          {
            "name": "no"
          }
        ]
      }
    },
    {
      "name": "juror",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "wallet",
            "type": "pubkey"
          },
          {
            "name": "nullifierHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "registeredTs",
            "type": "i64"
          },
          {
            "name": "votesCast",
            "type": "u32"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "jurorPolicy",
      "docs": [
        "Who may sit on a market's jury. `AnyRegistered` (0) is how older markets read it."
      ],
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "anyRegistered"
          },
          {
            "name": "verifiedOnly"
          }
        ]
      }
    },
    {
      "name": "jurorRegistered",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "wallet",
            "type": "pubkey"
          },
          {
            "name": "nullifierHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "proof",
            "docs": [
              "The World ID proof the attester verified, published so anyone can audit the attestation."
            ],
            "type": "bytes"
          }
        ]
      }
    },
    {
      "name": "marketMeta",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "pmMarket",
            "type": "pubkey"
          },
          {
            "name": "marketId",
            "type": "u64"
          },
          {
            "name": "creator",
            "type": "pubkey"
          },
          {
            "name": "yesMint",
            "type": "pubkey"
          },
          {
            "name": "noMint",
            "type": "pubkey"
          },
          {
            "name": "pmVault",
            "type": "pubkey"
          },
          {
            "name": "endTs",
            "type": "i64"
          },
          {
            "name": "question",
            "type": "string"
          },
          {
            "name": "rules",
            "type": "string"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "marketStatus"
              }
            }
          },
          {
            "name": "minBond",
            "type": "u64"
          },
          {
            "name": "maxBond",
            "type": "u64"
          },
          {
            "name": "bondBps",
            "type": "u16"
          },
          {
            "name": "livenessSecs",
            "type": "i64"
          },
          {
            "name": "voteSecs",
            "type": "i64"
          },
          {
            "name": "minVotes",
            "type": "u32"
          },
          {
            "name": "maxExtensions",
            "type": "u8"
          },
          {
            "name": "bondAmount",
            "docs": [
              "Bond of the current proposal (snapshotted when proposed)."
            ],
            "type": "u64"
          },
          {
            "name": "proposer",
            "type": "pubkey"
          },
          {
            "name": "proposedOutcome",
            "type": {
              "defined": {
                "name": "outcome"
              }
            }
          },
          {
            "name": "proposalTs",
            "type": "i64"
          },
          {
            "name": "challenger",
            "type": "pubkey"
          },
          {
            "name": "disputeEndTs",
            "type": "i64"
          },
          {
            "name": "votesYes",
            "type": "u32"
          },
          {
            "name": "votesNo",
            "type": "u32"
          },
          {
            "name": "round",
            "docs": [
              "Incremented each time a dispute is aborted; votes are scoped to a round."
            ],
            "type": "u8"
          },
          {
            "name": "extensions",
            "type": "u8"
          },
          {
            "name": "finalOutcome",
            "type": {
              "defined": {
                "name": "outcome"
              }
            }
          },
          {
            "name": "resolvedTs",
            "type": "i64"
          },
          {
            "name": "disputed",
            "type": "bool"
          },
          {
            "name": "bounty",
            "docs": [
              "Resolution bounty held in escrow: creator/anyone top-ups + swept pm-AMM creator fees."
            ],
            "type": "u64"
          },
          {
            "name": "jurorPool",
            "type": "u64"
          },
          {
            "name": "majorityVotes",
            "type": "u32"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "escrowBump",
            "type": "u8"
          },
          {
            "name": "authorityBump",
            "type": "u8"
          },
          {
            "name": "fallback",
            "docs": [
              "Appended last so that markets created before it still deserialize (as `Unset`)."
            ],
            "type": {
              "defined": {
                "name": "fallback"
              }
            }
          },
          {
            "name": "jurorPolicy",
            "docs": [
              "Appended after `fallback` for the same reason; older markets read `AnyRegistered`."
            ],
            "type": {
              "defined": {
                "name": "jurorPolicy"
              }
            }
          }
        ]
      }
    },
    {
      "name": "marketResolved",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "marketMeta",
            "type": "pubkey"
          },
          {
            "name": "pmMarket",
            "type": "pubkey"
          },
          {
            "name": "outcome",
            "type": {
              "defined": {
                "name": "outcome"
              }
            }
          },
          {
            "name": "disputed",
            "type": "bool"
          },
          {
            "name": "votesYes",
            "type": "u32"
          },
          {
            "name": "votesNo",
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "marketStatus",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "open"
          },
          {
            "name": "proposed"
          },
          {
            "name": "disputed"
          },
          {
            "name": "resolved"
          }
        ]
      }
    },
    {
      "name": "nullifier",
      "docs": [
        "One per World ID nullifier: a human can register only one juror wallet."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "wallet",
            "type": "pubkey"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "outcome",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "yes"
          },
          {
            "name": "no"
          }
        ]
      }
    },
    {
      "name": "pendingAttester",
      "docs": [
        "An attester change the admin scheduled; anyone sees it on-chain before it takes effect."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "newAttester",
            "type": "pubkey"
          },
          {
            "name": "effectiveTs",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "verifiedHuman",
      "docs": [
        "Marks a juror whose World ID proof the attester actually verified. Demo jurors (registered",
        "while the server simulates World ID) never get one, so a market can keep them off its jury."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "wallet",
            "type": "pubkey"
          },
          {
            "name": "verifiedTs",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "vote",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "marketMeta",
            "type": "pubkey"
          },
          {
            "name": "juror",
            "type": "pubkey"
          },
          {
            "name": "round",
            "type": "u8"
          },
          {
            "name": "outcome",
            "type": {
              "defined": {
                "name": "outcome"
              }
            }
          },
          {
            "name": "claimed",
            "type": "bool"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    }
  ],
  "constants": [
    {
      "name": "authoritySeed",
      "type": "bytes",
      "value": "[97, 117, 116, 104, 111, 114, 105, 116, 121]"
    },
    {
      "name": "configSeed",
      "type": "bytes",
      "value": "[99, 111, 110, 102, 105, 103]"
    },
    {
      "name": "escrowSeed",
      "type": "bytes",
      "value": "[101, 115, 99, 114, 111, 119]"
    },
    {
      "name": "jurorSeed",
      "type": "bytes",
      "value": "[106, 117, 114, 111, 114]"
    },
    {
      "name": "marketMetaSeed",
      "type": "bytes",
      "value": "[109, 101, 116, 97]"
    },
    {
      "name": "nullifierSeed",
      "type": "bytes",
      "value": "[110, 117, 108, 108, 105, 102, 105, 101, 114]"
    },
    {
      "name": "pendingAttesterSeed",
      "type": "bytes",
      "value": "[112, 101, 110, 100, 105, 110, 103, 45, 97, 116, 116, 101, 115, 116, 101, 114]"
    },
    {
      "name": "verifiedSeed",
      "type": "bytes",
      "value": "[118, 101, 114, 105, 102, 105, 101, 100]"
    },
    {
      "name": "voteSeed",
      "type": "bytes",
      "value": "[118, 111, 116, 101]"
    }
  ]
};
