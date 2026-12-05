use anchor_lang::prelude::*;

#[error_code]
pub enum VerdictError {
    #[msg("Only the config admin can do this")]
    Unauthorized,
    #[msg("Attester signature does not match the configured attester")]
    BadAttester,
    #[msg("Market must last more than 5 minutes")]
    MarketTooShort,
    #[msg("Question must be 1-64 bytes")]
    InvalidQuestion,
    #[msg("Rules text too long")]
    RulesTooLong,
    #[msg("Parameter out of bounds")]
    InvalidParams,
    #[msg("pm-AMM account does not match its expected address")]
    BadPmAmmAccount,
    #[msg("Market has not ended yet")]
    MarketNotEnded,
    #[msg("Market is not in the expected state for this action")]
    WrongStatus,
    #[msg("Challenge window is closed")]
    ChallengeWindowClosed,
    #[msg("Challenge window is still open")]
    ChallengeWindowOpen,
    #[msg("Proposer cannot challenge their own proposal")]
    SelfChallenge,
    #[msg("Voting is closed")]
    VotingClosed,
    #[msg("Voting is still open")]
    VotingOpen,
    #[msg("Parties to the dispute cannot be jurors")]
    PartyCannotVote,
    #[msg("Jurors holding a position in this market cannot vote")]
    JurorHasPosition,
    #[msg("Token account address does not match the juror's associated account")]
    BadJurorTokenAccount,
    #[msg("Jurors must register before the outcome was proposed")]
    RegisteredTooLate,
    #[msg("Token account owner does not match")]
    BadTokenOwner,
    #[msg("This vote did not side with the final outcome")]
    NotInMajority,
    #[msg("Reward already claimed")]
    AlreadyClaimed,
    #[msg("Dispute has no decision yet: extend it with finalize or abort it")]
    NoDecision,
    #[msg("Dispute can still be extended or decided")]
    CannotAbortYet,
    #[msg("Only the program upgrade authority can initialize the config")]
    NotUpgradeAuthority,
    #[msg("Proof data too long")]
    ProofTooLong,
    #[msg("Math overflow")]
    MathOverflow,
    #[msg("Parties to the dispute that was just aborted cannot propose the next answer")]
    PartyOfAbortedRound,
    #[msg("Disputes on this market ended without a decision too many times: it settles to its fallback answer")]
    FallbackDue,
    #[msg("This market only accepts jurors whose World ID proof was verified, not demo jurors")]
    NeedsVerifiedJuror,
    #[msg("The attester can't be changed here: schedule it with propose_attester")]
    AttesterChangeNeedsDelay,
    #[msg("The new attester is not effective yet")]
    AttesterChangeNotDue,
}
