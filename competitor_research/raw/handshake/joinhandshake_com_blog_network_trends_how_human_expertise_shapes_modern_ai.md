# How human expertise shapes modern AI

URL: https://joinhandshake.com/blog/network-trends/how-human-expertise-shapes-modern-ai/
Description: Exploring why human judgment, skill, and expertise remain essential to training modern AI and how people shape the future of artificial intelligence.

How human expertise shapes modern AI
Skip to content
Employers
Job seekers
Career centers
AI Skills Studio
Handshake AI
Research
Sign up
Resources library
Resource library
Search
How human expertise shapes modern AI
By 
Guga Gogia and Francisco Guzmán
Article
Data insights
share this post
Share the Blog on X (opens in new window)
Share the Blog on Linkedin (opens in new window)
Share the Blog on Facebook (opens in new window)
Share the Blog on Email (opens in new window)
Copy blog link
Copied!
Why the future of artificial intelligence rests in the hands of the human craftsman
This is the second entry in our series on human-generated data and why it deserves thoughtful, responsible stewardship as the field advances. Read the first essay 
here
.
Preamble: 
Today, as it becomes clearer that the performance of AI systems is bottlenecked by the quality of their data, human input is becoming more important than ever. The base model of modern LLMs, such as ChatGPT and Claude, still comes from a massive pretraining phase in which the system learns to predict the next token across broad swaths of the internet. But by itself that yields only a gifted 
parrot
: fluent, flexible, and capable of surprising insight, yet unmoored from truth, ethics, or domain-specific rigor.
In May 1997, the reigning world chess champion walked into a windowless room at the Equitable Center in New York to face IBM’s Deep Blue, a chess supercomputer. Garry Kasparov had beaten Deep Blue the year before with 4-2. Since then Deep Blue has been upgraded, rewritten, tuned and most importantly, 
coached
 even more. The official story casts the match as a turning point in the struggle between carbon vs silicon
1
. However it would be unfair to dismiss that embedded in Deep Blue’s evaluation function, entangled in its parameters, was the judgment of a human grandmaster.
Deep Blue was not 
self-taught 
in the modern sense. It was a handcrafted artifact assembled by a small, high-intensity collective. IBM engineers wrote hundreds of thousands of lines of code and designed custom hardware. They loaded the machine with databases of grandmaster games, opening books, and endgame tablebases—compact encodings of decades of human play. Above all, they hired Grandmaster Joel Benjamin to serve as the machine’s intellectual sparring partner
1
.
Benjamin played take-back games against the system, probing the places where raw calculation led to strategically hollow positions. If the machine grabbed a pawn but walked into a mate, or failed to appreciate a long-term king attack, Benjamin flagged the failure. He then worked with engineers to tune the evaluation function, the part of the program that decides which positions are good or bad. Deep Blue was a kind of collective intelligence: a tight, elite circle of engineers curating and encoding the judgment of a grandmaster into silicon. Benjamin was a gatekeeper on what the machine would learn. Deep Blue was less an alien intelligence than a crystallized committee.
The psychological dance between man and machine actually highlights something wonderful about human perception of technology. Kasparov won Game 1, but he was deeply unsettled by the machine's 44th move. In a completely lost position, Deep Blue played a nonsensical rook move, which was actually a software bug, a 
fail-safe
 triggered as it could not find a good move, but Kasparov didn't see a glitch, or to use a modern term, hallucination. He convinced himself the machine had seen a hidden depth, treating the glitchy software as an oracle possessing a superior intelligence beyond his own understanding.
Unnerved by what was actually a computer bug, Kasparov played tentatively in the second game, which became the turning point of the match. Deep Blue played a suffocating, human-style squeeze. Instead of greedily grabbing material as a computer typically would, Deep Blue restricted Kasparov's counterplay, a sophisticated, positional decision that felt indistinguishably human. Kasparov resigned in a position that was later found to be a draw, and immediately accused IBM of cheating. He could not believe a machine could find such subtle moves without a human Grandmaster intervening during the game. He was right about the human intervention, but wrong about the timing: the Grandmaster had already ghost-written the machine's intuition months prior to the game.
The commodification of logic
If Deep Blue represented the triumph of disciplined craftsmanship, the early era of Big Data showcased what happens when human intelligence is organized at scale. As the demand for training data exploded in the 2010s for deep learning algorithms, researchers turned toward the industrial scale of platforms like Amazon Mechanical Turk (MTurk). The wager was straightforward: throw millions of labeling tasks at a large, low-paid crowd, and let the truth emerge from the averages. The platform certainly made that scale possible: by 2014, MTurk already counted more than 500,000 workers from 190 countries
2
.
Sometimes, the bet paid off. For simple questions such as 
Is there a cat in this image?
 or 
Is this headline positive or negative?
, independent workers could collectively generate signals that were as reliable as, or better than, what social scientists were getting from traditional student samples and online panels. 
However, as the demand for scale increased, the structural opacity of the platform introduced a dynamic known to economists as a 
market for lemons, 
where the difficulty of verifying quality encourages bad behavior. While highly experienced workers continued to provide high-fidelity data, the broader pool became diluted. By 2018, researchers identified that roughly 25 percent of responses on the platform were of dubious quality, with 16.1 percent of responses in some samples originating from blacklisted IP addresses associated with server farms or bots
3
. A 2022 replication of earlier surveys reported that unusable data grew from just over 2 percent of cases in 2013 to nearly 90 percent in one large sample, underscoring how fragile the marketplace becomes when screening is weak
4
. 
Since 2018, however, MTurk has also become deeply embedded in the modern AI ecosystem: Amazon uses the MTurk workforce for services such as SageMaker Ground Truth and Amazon Augmented AI, making Turkers a default pool for large-scale data-labeling workflows. At the same time, a growing ecosystem of managed data-labeling providers, which are offering curated workforces, multilayer quality control, and stronger privacy and compliance guarantees, have captured a growing share of high-stakes AI data projects, pushing MTurk toward more low-stakes, or highly price-sensitive tasks within the broader training-data supply chain.
The modern assembly line: RLHF
Today, as it becomes clearer that the performance of AI systems is bottlenecked by the quality of their data
5
, human input is becoming more important than ever. The base model of modern LLMs, such as ChatGPT and Claude, still comes from a massive pretraining phase in which the system learns to predict the next word across broad swaths of the internet. But by itself that yields only a gifted parrot: fluent, flexible, and capable of surprising insight, yet unmoored from truth, ethics, or domain-specific rigor.
The crucial step now is Reinforcement Learning from Human Feedback (RLHF). In RLHF, humans, often highly trained ones, rank, correct, and rewrite model outputs. Those preferences are then used to train a reward model that teaches the system what kinds of answers are better, safer, or more useful. It is the industrialization of the Joel Benjamin role: craftsmen filtering and refining what the machine is allowed to count as good thinking.
Critically, this is no longer just anonymous crowd work. Just as with Deep Blue and the chess grandmaster, when an AI is being tuned for biology, the labelers aren’t random clickers; they’re biologists correcting hallucinated protein structures. When it is tuned for law, the judges are lawyers refining how the model cites cases, handles precedent, or drafts a motion. In medicine, clinicians help constrain how an AI presents differential diagnoses or triage recommendations. In short, thousands of experts are being leveraged to supervise the work of the models.
Even the 
tests 
we use to evaluate models are becoming acts of craftsmanship. When we say a model can pass parts of the bar exam or medical licensing tests, we are leaning on decades of human effort to design those exams as proxies for real expertise. New, AI-native benchmarks go further. GDP-style evaluation frameworks that estimate how much a model could contribute to economic output
6
 or domain-specific suites that simulate doctor-patient conversations
7
, courtroom arguments
8
, or scientific peer review
9
 are attempts to encode nuanced human judgment into test form.
In other words, we are now crafting not just the 
answers
 that models should give, but the 
questions
 we use to decide whether those answers are any good. Benchmarks in law, medicine, and economics have become the scaffolding that guides models toward trustworthy behavior. They are themselves products of collective intelligence: committees of experts arguing over rubrics, edge cases, and failure modes.
The centaur's redemption
For all the anxiety about AI replacing humans, the deeper story is about the elevation and reconfiguration of human intelligence. After his defeat by Deep Blue, Garry Kasparov did not retire in despair. He invented Centaur Chess, where humans play alongside computers against other human–machine teams. In these matches, the winner is rarely the strongest engine or the player. It is the best 
team
: the player who knows when to lean on brute-force calculation and when to override it with strategic intuition.
Centaur Chess anticipates the broader pattern of the AI age. In Machine Translation, for example, the industry has moved from doing translation from scratch, to using AI outputs as a first draft, then is 
quality estimated 
or scored by another model, and later 
post-edited
 by a human and verified. Examples of this human-machine collaboration abound and are poised to be the future of human work. 
In law, the most effective practitioners will be those who use models to sift cases, draft arguments, and pressure-test strategies, while retaining the authority to interpret norms and navigate ambiguity. In medicine, clinicians who blend model suggestions with judgment, ethics, and local context will outperform either AI alone or unaided doctors. In science, the most productive labs will treat models as collaborators in hypothesis generation, experimental design, and literature review, not as oracles to obey or black boxes to ignore.
The real question, then, is no longer 
Can AI beat us?
 but 
How can we best work with it?.
 As Andrej Karpathy has put it, 
LLMs are “ghosts”
 distilled from the world’s text. We now have to decide what kind of ghosts we want to summon, and how to educate them: which documents count as ground truth, whose judgment shapes reward models, which benchmarks define 
safe, capable, or expert.
AI is our most advanced instrument for compressing and redeploying human collective intelligence. Tuning this instrument is a societal project, requiring institutions that look like scientific communities, editorial boards, exam committees, and professional societies to choreograph how machines reason. The architects of the oracle will be the communities, companies, and countries that learn how to teach these “ghosts” effectively by translating dispersed human wisdom into the structured fuel to power them.
Stay tuned for the next essay in this series, where we will continue exploring the role of human-generated data in shaping trustworthy AI.
The water we swim in: Data as the foundation of trustworthy AI

The water we swim in: Data as the foundation of trustworthy AI

Please cite this work as:
Gogia, Guram and Guzmán, Francisco, "How human expertise shapes modern AI", Handshake AI, Jan 2026.
Or use the BibTeX citation:
@article{Gogia2026How,
 author = {Gogia, Guram and Guzmán, Francisco },
 title = {How Human Expertise Shapes Modern AI},
 journal = {Handshake AI},
 year = {2026},
 note = {https://joinhandshake.com/blog/network-trends/how-human-expertise-shapes-modern-ai/}
}
References
Hsu, F. H. (2022). 
Behind Deep Blue: Building the computer that defeated the world chess champion
. Princeton University Press.
Paolacci, G., & Chandler, J. (2014). Inside the Turk: Understanding Mechanical Turk as a participant pool. 
Current directions in psychological science
, 
23
(3), 184-188.
Ahler, D. J., Roush, C. E., & Sood, G. (2025). The micro-task market for lemons: Data quality on Amazon's Mechanical Turk. 
Political Science Research and Methods
, 
13
(1), 1-20.
Marshall, C. C., Goguladinne, P. S., Maheshwari, M., Sathe, A., & Shipman, F. M. (2023, April). Who broke Amazon Mechanical Turk? An analysis of crowdsourcing data quality over time. In 
Proceedings of the 15th ACM Web Science Conference 2023
 (pp. 335-345).
https://joinhandshake.com/blog/network-trends/foundation-of-trustworthy-ai/ (https://joinhandshake.com/blog/network-trends/foundation-of-trustworthy-ai/)
Patwardhan, Tejal, et al. "Gdpval: Evaluating ai model performance on real-world economically valuable tasks." 
arXiv preprint arXiv:2510.04374
 (2025).
Arora, Rahul K., et al. "Healthbench: Evaluating large language models towards improved human health." 
arXiv preprint arXiv:2505.08775
 (2025).
Guha, Neel, et al. "Legalbench: A collaboratively built benchmark for measuring legal reasoning in large language models." 
Advances in neural information processing systems
 36 (2023): 44123-44279.
Sun, Liangtai, et al. "Scieval: A multi-level large language model evaluation benchmark for scientific research." 
Proceedings of the AAAI Conference on Artificial Intelligence
. Vol. 38. No. 17. 2024.
Related stories
The career network
for the AI economy
The career network
for the AI economy
Students
Students
Students
Who's hiring
Who's hiring
Career tips
Career tips
Handshake AI
Handshake AI
Handshake AI
Fellowship program
Fellowship program
Opportunities
Opportunities
Legal
Legal
Help center
Help center
Employers
Employers
Employers
Pricing
Pricing
Request demo
Request demo
Career centers
Career centers
Career centers
Marketing toolkit
Marketing toolkit
Security
Security
Request demo
Request demo
Company
Company
Company
About
About
Join us
Join us
Press
Press
Blog
Blog
Support
Support
Support
Careers help center
Careers help center
Contact
Contact
Legal hub
Legal hub
Your Privacy Choices
Your Privacy Choices
Privacy policy
Privacy policy
Accessibility
Accessibility
Terms of service
Terms of service
©
2026
 Handshake. All rights reserved
©
2026
 Handshake. All rights reserved
Sign up
Log in
