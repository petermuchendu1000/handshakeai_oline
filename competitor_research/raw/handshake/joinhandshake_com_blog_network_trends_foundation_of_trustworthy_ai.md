# Reflections on human-generated data and AI

URL: https://joinhandshake.com/blog/network-trends/foundation-of-trustworthy-ai/
Description: Exploring why human data is central to trustworthy AI and why ethical, careful stewardship is essential for the next era of model training.

Reflections on human-generated data and AI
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
The water we swim in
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
Data as the foundation of trustworthy AI
This is the first entry in our series on human-generated data and why it deserves thoughtful, responsible stewardship as the field advances.
Preamble: 
We are entering a new era where the primary constraint on AI progress is no longer compute, but the availability of high-quality, domain-specific, human-curated datasets, ranging from complex reasoning chains to expert judgements. This is where human data differs from found data. These datasets are not discovered; they are made, emerging from a choreography of creation, curation, and validation. This shift has turned data production into one of the most exciting and complex lines of modern AI research.
There are these two young fish swimming along and they happen to meet an older fish swimming the other way, who nods at them and says, 
Morning, boys. How’s the water?
 And the two young fish swim on for a bit, and then eventually one of them looks over at the other and goes, 
What the hell is water?
– David Foster Wallace, This is Water
The invisible medium
For many years, researchers in Artificial Intelligence have turned a singular focus on building models, algorithms, recipes, and systems. We celebrate soaring parameter counts, novel attention mechanisms, and ever larger compute clusters with colossal energy requirements, and we wonder at these incredible and exotic marine organisms, without giving much mention to their environment.
But as in Wallace’s parable,
1
 the most obvious thing is the hardest to notice, let alone name. We treat the water, i.e. the data that surrounds and sustains this entire sociotechnical ecosystem, as the background. It appears as a passive resource, a silent driver of the engine of intelligence, rather than as the medium that actually shapes what these systems and the societies deploying them can see, learn, and do.
Indeed, some of the most striking recent gains in large language model (LLM) performance have not come solely from better code or compute. As recent works
2

3
 underscore, the leap from 
awkward autocomplete
 to systems that code with style or grasp nuance with eerie precision rests on the breadth and depth of the human expression they ingest: books, manuals, problem–solution pairs, and code repositories, just to name a few. Put simply: models got better because the 
environment
 got better.
Here we make two arguments:
Data is the unsung hero. 
It's been established that purely algorithmic and compute-based gains face diminishing returns unless they are matched by better data. This is not new knowledge: the Chinchilla results
2
 show that, for a fixed training budget, performance is maximized by giving a model enough tokens to fully train it. Arguably, 
scaling laws
 are, in effect, laws about training on the right distribution at the right density, and almost never about parameter counts in isolation, despite how we market them. In that regime, the most reliable way to improve performance is to improve the training data: its quantity, coverage, and structure; rather than to keep adding parameters or minor architectural tweaks. 
The marginal FLOP is cheap, the marginal non-trivial bit of data is not. Data has become more and more the secret 
moat
 that model developers refrain from disclosing, not to give away their competitive edge. Yet, our reporting norms still pretend the primary levers are exclusively architectural: multi-billion dollar systems summarize months of data-centric ML work in a single line about 
removing low-quality content
. As a result, scientific publications read more like cookbook recipes with the sizes and brands of pots and pans clearly stated, but the main ingredients redacted. 
Post-training is all about data.
 Many of the most surprising capability jumps in recent models have come from deliberate work on how data is used during model post-training. For example, advances in mathematical reasoning, like solving Olympiad-level geometry
3
 without hand-crafted demonstrations, hinge on generating, filtering, and staging large corpora of problems and proofs, not on radically 
new
 architectures. 
The real innovation requires large levels of data-mix design and curation: selecting which tasks to show at what time during RL training, how hard to make them to increase training success, which cross-capabilities to mix-in, how to filter noise, etc. In effect, researchers are hand-designing implicit curricula and reward structures, then attributing the gains to 
emergent
 model behavior. So far we’ve seen this most clearly in a few domains like math; we have barely begun to discover what kinds of data regimes and training setups are suitable for other disciplines or categories. 
Sadly, despite all the careful design work that goes into post-training data recipes, very little is thoroughly benchmarked, shared, or even described with the same care we devote to optimizer hyperparameters. If the last decade was about learning how to scale models, the next one will be about coming to terms with the fact that our most powerful knobs are the ones we currently document the least: their data-ingredients, data-recipes and data-nutrition facts.
The human touch
We are entering a new era where the primary constraint on AI progress is no longer just GPU availability, but the availability of high-quality, domain-specific, and targeted human-curated datasets that range from complex reasoning chains to expert critiques created under clear instructions. This shift is driven by the fact that the low-hanging fruit of the public internet has largely been harvested. Existing web text, while abundant, is often divorced from the context that makes human expertise useful. To push models to 
expert-level
, we need curated, high-signal examples of reasoning, judgment, and edge-case handling that encode how skilled people actually think and decide.
But beyond this capability ceiling, there is a clear economic constraint at play. As researchers from Mechanize argue, the skyrocketing cost of compute for reinforcement learning (RL) makes low-quality data fiscally unsustainable.
4
 The compute cost to train against a single RL task is projected to reach thousands of dollars, thus feeding models cheap or low-skill labeled data is akin to 
putting cheap tires on a Ferrari
—it wastes the performance potential of the expensive asset. Consequently, the industry is moving away from mass, low-paid contractor pools toward a model where labs pay premiums for high-context tasks crafted by domain experts, prioritizing signal density over sheer volume to ensure the compute investments yield returns.
This is where human data differs from 
found
 data. These datasets are not discovered; they are 
made
. They emerge from a choreography of creation, curation, and validation. This shift has turned data production into one of the most exciting and complex lines of modern AI research, revealing it to be a scaled scientific negotiation process. 
5
In this view, a high-quality data point is not merely 
correct
; it is the result of a dynamic interplay between annotators debating nuance, reviewers enforcing standards, and the software interfaces that shape their workflow. The outcome is not just a pile of tokens, but a structured, socially produced record of judgment.
A vision for human data in AI
This realization forces us to confront 
the water
 itself. We cannot keep asking 
what the hell is water?
 and hope for progress. We have to analyze its properties, its 
chemical composition
, understand its flow, and build in instruments that tell us when it is safe and when it is poisonous in order to filter its toxins.
In addition, we must define what valuable data is, grounded on how the models trained with such data learn to perform tasks that are 
actually
 valuable for human activity not just academic benchmark improvement.
Finally, we need a holistic vision that acknowledges the social construction of data, tying together ethical imperatives with technical advances. This requires a break from the past, in which human-generated tasks were divorced from the experience of humans producing the work.
In a nutshell, we need to move towards the design of data workflows based on provenance, judgment, and fair compensation, while measuring both data quality and data value. In doing so, we’ll continue to improve models in ways that are robust, useful, and worthy of trust. The sophistication of the model matters, but without a healthy data ecosystem to sustain it, even the most powerful algorithms cannot reach their full potential.
In a series of essays, we will make the argument for human data as the foundation of trustworthy AI, calling for the creation of such data with responsibility and intelligence.
Stay tuned for the next essay in this series, where we will continue exploring the role of human-generated data in shaping trustworthy AI.
How human expertise shapes modern AI

How human expertise shapes modern AI

Welcoming Francisco “Paco” Guzmán to Handshake AI

Please cite this work as:
Gogia, Guram and Guzmán, Francisco, "The water we swim in", Handshake AI, Dec 2025.
Or use the BibTeX citation:
@article{Gogia2025Water,
 author = {Gogia, Guram and Guzmán, Francisco },
 title = {The water we swim in},
 journal = {Handshake AI},
 year = {2025},
 note = {https://joinhandshake.com/blog/network-trends/foundation-of-trustworthy-ai/}
}
References
Wallace, David Foster. 
This is water: Some thoughts, delivered on a significant occasion, about living a compassionate life
. Hachette UK, 2009.
Hoffmann, Jordan, et al. "Training compute-optimal large language models." 
arXiv preprint arXiv:2203.15556
 (2022).
Trinh, Trieu H., et al. "Solving olympiad geometry without human demonstrations." 
Nature
 625.7995 (2024): 476-482.
Cheap RL Tasks Will Waste Compute.” 
Mechanize Inc.
, www.mechanize.work/blog/cheap-rl-tasks-will-waste-compute/. Accessed 24 Nov. 2025. 
Latour, Bruno. 
Science in action: How to follow scientists and engineers through society
. Harvard university press, 1987.
Schulman, John and Thinking Machines Lab, "LoRA Without Regret", Thinking Machines Lab: Connectionism, Sep 2025.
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
