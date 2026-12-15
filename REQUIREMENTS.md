# Requirements

- **R1** Users **MUST** be able to start editing/giving feedback on every page.
- **R2** Users **MUST** be able to login with a git provider or stay anonymous
- **R3** Each instance **MUST** link to a git provider repository
- **R4** The tool **MUST** work on any site, through a site plug-in that says which parts can be commented on and how to identify and name them.
  - **R4.1** There **SHOULD** be a plug-in for PreTeXt books.

### Feedback

#### Editing
- **R5** Logged in users **SHOULD** be able to edit content
  - **R5.1** Users **SHOULD** be able perform a find and replace
    - **R5.1.1** Users **SHOULD** be able to define the scope of find and replace

Commenting
- **R6** Logged in users and anonymous **SHOULD** be able to leave comments
  - **R6.1** Each comment/edit **SHOULD** show whether it is sent, not sent yet, or changed since it was sent.
  - **R6.2** If users are able to leave comments, then users  **MUST**  be able to edit and delete their comments.
  - **R6.3** Users **MUST** be able to comment on a few selected words within one part. The words are quoted with the comment and highlighted on the page.
  - **R6.4** Users **MUST** be able to send their comments on a page as an issue on the site's repository.
  - **R6.5** Once the team closes an issue, the user's next feedback on that page **MUST** start a new issue.
- **R7** A site **COULD** let users see open feedback on the page.

### Link to SVC
- **R8** Each element **COULD** have an SVC identifier
- **R9** Logged in users working in a SVC repository **SHOULD** be able to create a new variant.

### Security


# Overview
 
This document will detail what the feedback tool is designed to do. Humans maintain this file. AI agents read it but do not change it.

- Each requirement has a number, such as R2, R2.1 or R2.1.1. Numbers never change and are never reused, so they can be cited in PRs (for example "implements R2.1"). If a requirement is removed, strike it through and keep its number.
- Each requirement has a priority:
  - **MUST**: the product is not acceptable without it.
  - **SHOULD**: important, but the product can ship without it for now.
  - **COULD**: nice to have.

# Glossay of terms
- "git provider" - GitHub/Forgejo Any git serivce that can manage issue tracking
- "SVC" - IDEMS Symantic Version Control System
- "Variant" - SVC Repository of Child
- "Base" - SVC Repository of Parent
