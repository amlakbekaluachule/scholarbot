/* ScholarBot live-demo seed data.
 * Mirrors prisma/seed.ts themes (the Web Development course is the seeded
 * course, expanded) and adds demo courses so the catalog, tutor, quiz,
 * flashcards and analytics all have real material to work with.
 * Everything here runs client-side; no backend or key required. */
window.SCHOLARBOT_COURSES = [
  {
    id: 'web-dev',
    title: 'Introduction to Web Development',
    category: 'Web Development',
    level: 'Beginner',
    duration: 40,
    rating: 4.8,
    learners: 12480,
    instructor: 'John Instructor',
    icon: '🌐',
    hue: 38,
    description:
      'Learn the fundamentals of web development including HTML, CSS, and JavaScript. This comprehensive course will take you from beginner to building your first web applications.',
    lessons: [
      {
        id: 'web-html',
        title: 'Getting Started with HTML',
        description: 'Learn the basics of HTML structure and tags',
        duration: 30,
        isFree: true,
        terms: [
          ['HTML', 'HyperText Markup Language, the standard markup language for creating web pages.'],
          ['Element', 'A unit of HTML made of a start tag, content, and an end tag.'],
          ['Semantic HTML', 'Using tags that describe meaning, such as header, nav, main, and article.'],
        ],
        content:
          '<h3>What is HTML?</h3><p>HTML (HyperText Markup Language) is the standard markup language for creating web pages. Browsers read HTML documents and render them as the pages you see, using tags to describe structure rather than appearance.</p><p>Every HTML element is built from a start tag, its content, and usually an end tag. Semantic HTML uses tags that describe meaning, such as header, nav, main, and article, which helps accessibility tools and search engines understand the page.</p><pre><code>&lt;!DOCTYPE html&gt;\n&lt;html&gt;\n  &lt;head&gt;&lt;title&gt;My Page&lt;/title&gt;&lt;/head&gt;\n  &lt;body&gt;&lt;h1&gt;Hello World&lt;/h1&gt;&lt;/body&gt;\n&lt;/html&gt;</code></pre><p>Attributes add information to elements, for example a link destination with href or alternative text with alt. Well-structured HTML is the foundation that CSS styles and JavaScript makes interactive.</p>',
      },
      {
        id: 'web-css',
        title: 'CSS Fundamentals',
        description: 'Master CSS styling and layout',
        duration: 45,
        isFree: true,
        terms: [
          ['CSS', 'Cascading Style Sheets, the language used to style HTML elements.'],
          ['Selector', 'The pattern that chooses which elements a CSS rule applies to.'],
          ['Flexbox', 'A one-dimensional layout model for arranging items in rows or columns.'],
          ['Specificity', 'The weighting browsers use to decide which CSS rule wins.'],
        ],
        content:
          '<h3>Introduction to CSS</h3><p>CSS (Cascading Style Sheets) is used to style HTML elements. A CSS rule pairs a selector, which chooses the elements, with declarations that set properties such as color, spacing, and layout.</p><pre><code>selector {\n  property: value;\n}</code></pre><p>When rules conflict, specificity decides which declaration wins, and later rules override earlier ones at equal specificity. Flexbox arranges items along one dimension, while Grid lays out rows and columns together, and together they replaced float-based layouts.</p><p>Responsive design uses relative units and media queries so the same page adapts from a phone to a wide monitor without separate markup.</p>',
      },
      {
        id: 'web-js',
        title: 'JavaScript Basics',
        description: 'Introduction to JavaScript programming',
        duration: 60,
        isFree: false,
        terms: [
          ['Variable', 'A named container that holds a value a program can read and update.'],
          ['Function', 'A reusable block of code that takes inputs and can return a value.'],
          ['Event', 'A signal, such as a click or keypress, that JavaScript can respond to.'],
        ],
        content:
          '<h3>JavaScript Fundamentals</h3><p>JavaScript is a programming language that adds interactivity to web pages. Variables hold values, and modern JavaScript declares them with let for values that change and const for values that should not be reassigned.</p><pre><code>let name = "ScholarBot";\nconst year = 2026;\nlet isActive = true;</code></pre><p>Functions package reusable logic, taking inputs and returning values, and arrow functions give a compact syntax for small callbacks. JavaScript responds to events such as clicks and keypresses, which is how buttons, forms, and games react to the user.</p><p>Arrays and objects organise data, while loops and conditionals control which code runs and how often it repeats.</p>',
      },
      {
        id: 'web-dom',
        title: 'The DOM and Fetching Data',
        description: 'Manipulate pages and talk to APIs',
        duration: 55,
        isFree: false,
        terms: [
          ['DOM', 'The Document Object Model, the browser tree representation of a page.'],
          ['Fetch API', 'The browser interface for making HTTP requests from JavaScript.'],
          ['Promise', 'An object representing a value that will be available in the future.'],
        ],
        content:
          '<h3>The DOM and Fetching Data</h3><p>The Document Object Model is the browser tree representation of a page, and JavaScript reads and changes that tree to update what the user sees without reloading. Query selectors find elements, and textContent is the safe way to insert user-provided text because it never interprets markup.</p><p>The Fetch API makes HTTP requests from JavaScript and returns a Promise, an object representing a value that will be available in the future. Async and await syntax lets asynchronous code read like ordinary sequential code while the browser stays responsive.</p><pre><code>const res = await fetch("/api/courses");\nconst data = await res.json();</code></pre><p>Always handle failure paths, because networks drop and servers return errors, and a graceful message beats a frozen page.</p>',
      },
    ],
  },
  {
    id: 'ml-foundations',
    title: 'Machine Learning Foundations',
    category: 'AI & ML',
    level: 'Intermediate',
    duration: 36,
    rating: 4.9,
    learners: 9320,
    instructor: 'ScholarBot Faculty',
    icon: '🤖',
    hue: 262,
    description:
      'Supervised learning from first principles: loss functions, gradient descent, generalisation, and honest evaluation — the machinery under every modern AI system.',
    lessons: [
      {
        id: 'ml-supervised',
        title: 'Supervised Learning and Loss',
        description: 'What models actually optimise',
        duration: 50,
        isFree: true,
        terms: [
          ['Loss function', 'A measure of how wrong a model predictions are, which training minimises.'],
          ['Feature', 'An input variable a model uses to make a prediction.'],
          ['Label', 'The known correct output for a training example.'],
        ],
        content:
          '<h3>Supervised Learning and Loss</h3><p>Supervised learning trains a model on examples that pair input features with known labels, so the model learns a mapping it can apply to unseen inputs. A loss function measures how wrong the predictions are, and training is the search for parameters that make that loss small.</p><p>Regression predicts numbers and often uses squared error, while classification predicts categories and usually uses cross-entropy, which punishes confident wrong answers heavily. The choice of loss quietly defines what the model cares about, so it should match the real cost of mistakes.</p><p>Features carry the signal, and feature engineering — turning raw data into informative inputs — often matters more than the choice of algorithm.</p>',
      },
      {
        id: 'ml-gradient',
        title: 'Gradient Descent',
        description: 'Walking downhill in parameter space',
        duration: 55,
        isFree: true,
        terms: [
          ['Gradient', 'The vector of partial derivatives pointing in the direction of steepest increase.'],
          ['Learning rate', 'The step size that scales each gradient-descent update.'],
          ['Backpropagation', 'Applying the chain rule layer by layer to compute gradients in a network.'],
        ],
        content:
          '<h3>Gradient Descent</h3><p>Gradient descent minimises a loss by repeatedly stepping opposite to the gradient, the direction of steepest increase, so each step should reduce the loss. The learning rate scales the step size, and choosing it badly either crawls or diverges.</p><pre><code>w = w - learning_rate * gradient</code></pre><p>Stochastic gradient descent estimates the gradient from a small batch of examples, which makes each step cheap and adds noise that can help escape shallow minima. Backpropagation computes gradients in a neural network by applying the chain rule layer by layer from the output backwards.</p><p>Momentum accelerates descent by remembering past steps, smoothing the path through narrow valleys in the loss landscape.</p>',
      },
      {
        id: 'ml-overfit',
        title: 'Overfitting and Regularisation',
        description: 'Why training accuracy lies',
        duration: 45,
        isFree: false,
        terms: [
          ['Overfitting', 'Memorising training data so performance on new data suffers.'],
          ['Regularisation', 'Penalising model complexity to improve generalisation.'],
          ['Validation set', 'Held-out data used to tune choices without touching the test set.'],
        ],
        content:
          '<h3>Overfitting and Regularisation</h3><p>Overfitting is memorising the training data, including its noise, so performance on new data suffers even as training accuracy climbs. Generalisation — doing well on examples the model has never seen — is the only performance that matters in production.</p><p>Regularisation penalises complexity, for example by shrinking weights toward zero, trading a little training fit for much better generalisation. A validation set guides choices such as model size and stopping time, while the test set stays untouched until the final measurement.</p><p>More data, simpler models, and early stopping are the classic defences, and cross-validation estimates performance more reliably when data is scarce.</p>',
      },
      {
        id: 'ml-eval',
        title: 'Honest Evaluation',
        description: 'Metrics, leakage, and baselines',
        duration: 50,
        isFree: false,
        terms: [
          ['Precision', 'Of the items predicted positive, the fraction that truly are positive.'],
          ['Recall', 'Of the truly positive items, the fraction the model finds.'],
          ['Data leakage', 'Information from the future or the target sneaking into training features.'],
        ],
        content:
          '<h3>Honest Evaluation</h3><p>Accuracy misleads when classes are imbalanced, because predicting the majority class can score highly while finding nothing. Precision asks how many predicted positives are real, recall asks how many real positives were found, and the right balance depends on the cost of each error type.</p><p>Data leakage is information from the future or from the target sneaking into training features, producing offline scores that collapse in production. Time-based splits prevent leakage when data arrives over time, because the model is always tested on its future.</p><p>Every model should beat a dumb baseline, such as predicting the majority class or yesterday value, before its complexity is justified.</p>',
      },
    ],
  },
  {
    id: 'linear-algebra',
    title: 'Linear Algebra for Computing',
    category: 'Mathematics',
    level: 'Intermediate',
    duration: 30,
    rating: 4.7,
    learners: 6110,
    instructor: 'ScholarBot Faculty',
    icon: '📐',
    hue: 199,
    description:
      'Vectors, matrices, eigenstructure, SVD and PCA — the linear algebra that powers graphics, data science, and machine learning.',
    lessons: [
      {
        id: 'la-vectors',
        title: 'Vectors and Spaces',
        description: 'Geometry you can compute with',
        duration: 40,
        isFree: true,
        terms: [
          ['Vector', 'An ordered list of numbers representing a point or a displacement.'],
          ['Dot product', 'The sum of componentwise products, measuring alignment between vectors.'],
          ['Basis', 'A minimal set of vectors that spans a space without redundancy.'],
        ],
        content:
          '<h3>Vectors and Spaces</h3><p>A vector is an ordered list of numbers that can represent a point, a displacement, or a whole dataset of measurements. The dot product sums componentwise products and measures alignment, reaching its maximum when vectors point the same way and zero when they are perpendicular.</p><p>A basis is a minimal set of vectors that spans a space, meaning every vector in the space is a combination of basis vectors with unique coordinates. Dimension counts the basis size, and changing basis is how we rotate viewpoints without changing the underlying geometry.</p><p>Norms measure length, and cosine similarity compares direction while ignoring magnitude, which is why it is popular for comparing documents and embeddings.</p>',
      },
      {
        id: 'la-eigen',
        title: 'Matrices and Eigenvectors',
        description: 'Transformations and their invariant directions',
        duration: 55,
        isFree: false,
        terms: [
          ['Matrix', 'A rectangular array of numbers representing a linear transformation.'],
          ['Eigenvector', 'A nonzero vector whose direction a transformation preserves.'],
          ['Eigenvalue', 'The factor by which an eigenvector is scaled.'],
        ],
        content:
          '<h3>Matrices and Eigenvectors</h3><p>A matrix represents a linear transformation, and multiplying a matrix by a vector rotates, stretches, and shears that vector in a structured way. Matrix multiplication composes transformations, and order matters because rotating then stretching differs from stretching then rotating.</p><p>An eigenvector is a nonzero vector whose direction a transformation preserves, scaled by its eigenvalue. Eigenstructure reveals the natural axes of a transformation, which is why it appears in vibration analysis, ranking algorithms, and data compression.</p><p>Diagonalisation rewrites a matrix in its eigenbasis, where powers of the matrix become trivial to compute.</p>',
      },
      {
        id: 'la-svd',
        title: 'SVD and PCA',
        description: 'Compression, denoising, and latent structure',
        duration: 60,
        isFree: false,
        terms: [
          ['SVD', 'Singular value decomposition, factoring a matrix into rotations and a scaling.'],
          ['PCA', 'Principal component analysis, finding directions of maximum variance.'],
          ['Singular value', 'A nonnegative scale factor measuring importance of a component.'],
        ],
        content:
          '<h3>SVD and PCA</h3><p>The singular value decomposition factors any matrix into two rotations and a diagonal scaling, exposing its rank and its most important directions. Keeping only the largest singular values gives the best low-rank approximation, which is the mathematics behind image compression and recommender systems.</p><p>Principal component analysis finds directions of maximum variance in data, so projecting onto the top components preserves most information in far fewer dimensions. PCA is computed from the SVD of the centred data matrix, and the singular values tell you exactly how much variance each component explains.</p><p>Choosing how many components to keep is a trade-off between compression and fidelity, often read from a scree plot of singular values.</p>',
      },
      {
        id: 'la-least',
        title: 'Least Squares',
        description: 'Fitting lines to noisy worlds',
        duration: 45,
        isFree: false,
        terms: [
          ['Least squares', 'Choosing parameters that minimise the sum of squared residuals.'],
          ['Residual', 'The difference between an observed value and the model prediction.'],
          ['Projection', 'The closest point in a subspace to a given vector.'],
        ],
        content:
          '<h3>Least Squares</h3><p>Least squares chooses parameters that minimise the sum of squared residuals, where a residual is the gap between an observed value and the model prediction. Geometrically, the fitted values are the projection of the data vector onto the column space, the closest point in that subspace.</p><p>The normal equations solve the problem directly, while QR and SVD factorisations solve it more stably when columns are nearly dependent. Regularised least squares, or ridge regression, adds a penalty that stabilises solutions when features are collinear.</p><p>Linear regression is least squares with a statistical story, and its residuals should look like unstructured noise if the model is right.</p>',
      },
    ],
  },
  {
    id: 'topology',
    title: 'Topology and Geometry Lab',
    category: 'Mathematics',
    level: 'Advanced',
    duration: 28,
    rating: 4.9,
    learners: 3480,
    instructor: 'ScholarBot Faculty',
    icon: '🌀',
    hue: 318,
    description:
      'Continuity, homotopy, fundamental groups, and curvature — shape studied rigorously, with computation in mind.',
    lessons: [
      {
        id: 'top-spaces',
        title: 'Topological Spaces',
        description: 'Nearness without distance',
        duration: 50,
        isFree: true,
        terms: [
          ['Topology', 'A collection of open sets defining nearness without a distance.'],
          ['Open set', 'A set that contains a neighbourhood around each of its points.'],
          ['Homeomorphism', 'A continuous bijection with continuous inverse; spaces are the same shape.'],
        ],
        content:
          '<h3>Topological Spaces</h3><p>A topology is a collection of open sets that defines nearness without needing a distance, capturing which points cluster together. Continuity then means preimages of open sets are open, a definition that works far beyond ordinary geometry.</p><p>A homeomorphism is a continuous bijection with a continuous inverse, and homeomorphic spaces are the same shape as far as topology is concerned — the famous coffee cup and doughnut. Compactness generalises finiteness, and connectedness formalises being in one piece.</p><p>These abstractions pay off in data analysis, where the shape of a point cloud can reveal clusters and loops that coordinates hide.</p>',
      },
      {
        id: 'top-homotopy',
        title: 'Homotopy and Loops',
        description: 'When can one path deform into another?',
        duration: 55,
        isFree: false,
        terms: [
          ['Homotopy', 'A continuous deformation of one path or map into another.'],
          ['Fundamental group', 'The group of loop classes in a space, measuring its holes.'],
          ['Simply connected', 'A space where every loop can be contracted to a point.'],
        ],
        content:
          '<h3>Homotopy and Loops</h3><p>A homotopy is a continuous deformation of one path into another, like sliding a rubber band across a surface without tearing it. Loops that deform into each other are equivalent, and the equivalence classes form the fundamental group of the space.</p><p>The fundamental group measures holes: a circle has integer winding numbers, while a simply connected space lets every loop contract to a point. Computing these groups turns vague talk about shape into algebra that can be checked.</p><p>Persistent homology extends the idea to data, tracking loops and voids across scales to separate real structure from noise.</p>',
      },
      {
        id: 'top-curvature',
        title: 'Curvature and Flow',
        description: 'How spaces bend and smooth themselves',
        duration: 55,
        isFree: false,
        terms: [
          ['Curvature', 'A measure of how a space deviates from being flat.'],
          ['Geodesic', 'A locally shortest path in a curved space.'],
          ['Ricci flow', 'A process that evolves a metric to smooth out curvature.'],
        ],
        content:
          '<h3>Curvature and Flow</h3><p>Curvature measures how a space deviates from flatness, detected by how geodesics — locally shortest paths — converge or diverge. Positive curvature, like a sphere, pulls geodesics together, while negative curvature spreads them apart.</p><p>Graph curvature brings the idea to networks, where Ollivier-Ricci curvature compares neighbourhoods of adjacent nodes and flags bottleneck edges. Ricci flow evolves a metric to smooth curvature over time, famously used in the proof of the Poincaré conjecture.</p><p>Discrete curvature computations let these ideas run on meshes and graphs, connecting differential geometry to algorithms.</p>',
      },
      {
        id: 'top-discrete',
        title: 'Discrete Geometry',
        description: 'Simplices, complexes, and computation',
        duration: 45,
        isFree: false,
        terms: [
          ['Simplex', 'The simplest polytope in a dimension: point, segment, triangle, tetrahedron.'],
          ['Simplicial complex', 'A collection of simplices glued along shared faces.'],
          ['Betti number', 'A count of holes of a given dimension in a space.'],
        ],
        content:
          '<h3>Discrete Geometry</h3><p>A simplex is the simplest building block in each dimension — point, segment, triangle, tetrahedron — and a simplicial complex glues simplices along shared faces to build complicated shapes from simple pieces. Boundary operators record how each simplex is assembled from its faces.</p><p>Betti numbers count holes by dimension: components, loops, and voids, computed from the ranks of boundary matrices over a field. Vietoris-Rips complexes turn a point cloud into a complex by connecting points within a distance threshold.</p><p>These computations are the engine of topological data analysis, and they reduce geometry to linear algebra a computer can verify.</p>',
      },
    ],
  },
  {
    id: 'algorithms',
    title: 'Algorithms and Data Structures',
    category: 'Computer Science',
    level: 'Intermediate',
    duration: 42,
    rating: 4.8,
    learners: 10240,
    instructor: 'ScholarBot Faculty',
    icon: '⚙️',
    hue: 152,
    description:
      'Complexity analysis, sorting and searching, graph algorithms, and dynamic programming — the interview and engineering core.',
    lessons: [
      {
        id: 'alg-bigo',
        title: 'Big-O and Growth Rates',
        description: 'How algorithms scale',
        duration: 40,
        isFree: true,
        terms: [
          ['Big-O notation', 'An upper bound on growth rate as input size increases.'],
          ['Logarithmic time', 'Growth proportional to the logarithm of input size, like binary search.'],
          ['Amortised analysis', 'Averaging cost over a sequence of operations.'],
        ],
        content:
          '<h3>Big-O and Growth Rates</h3><p>Big-O notation bounds how running time grows as input size increases, ignoring constants and lower-order terms. Logarithmic time, as in binary search, scales beautifully, while quadratic time collapses on large inputs no matter how fast the machine is.</p><p>Amortised analysis averages cost over a sequence of operations, explaining why appending to a dynamic array is effectively constant time despite occasional expensive resizes. Space complexity matters too, especially for recursion depth and auxiliary structures.</p><p>Choosing an algorithm is choosing a growth rate, and growth rates decide what is feasible at scale.</p>',
      },
      {
        id: 'alg-sort',
        title: 'Sorting and Searching',
        description: 'Divide, conquer, and hash',
        duration: 50,
        isFree: true,
        terms: [
          ['Quicksort', 'A divide-and-conquer sort that partitions around a pivot element.'],
          ['Hash table', 'A structure mapping keys to buckets for average constant-time lookup.'],
          ['Binary search', 'Halving a sorted search space each step for logarithmic lookup.'],
        ],
        content:
          '<h3>Sorting and Searching</h3><p>Quicksort partitions an array around a pivot and recurses on each side, averaging n log n comparisons with excellent cache behaviour. Merge sort guarantees n log n and stability at the cost of extra memory, which is why it suits linked lists and external sorting.</p><p>Binary search halves a sorted space each step, turning a million candidates into about twenty comparisons. Hash tables trade memory for average constant-time lookup, and a good hash function spreads keys evenly across buckets.</p><p>No comparison sort can beat n log n in the worst case, a lower bound proved by counting possible orderings.</p>',
      },
      {
        id: 'alg-graphs',
        title: 'Graph Algorithms',
        description: 'Traversal and shortest paths',
        duration: 60,
        isFree: false,
        terms: [
          ['Breadth-first search', 'Exploring a graph level by level from a source node.'],
          ['Dijkstra algorithm', 'Shortest paths in graphs with nonnegative edge weights.'],
          ['Adjacency list', 'Storing each node neighbours explicitly for sparse graphs.'],
        ],
        content:
          '<h3>Graph Algorithms</h3><p>Breadth-first search explores a graph level by level and finds shortest paths in unweighted graphs, while depth-first search dives deep and underpins topological sorting and cycle detection. Adjacency lists store neighbours explicitly and keep sparse-graph algorithms fast.</p><p>Dijkstra algorithm computes shortest paths with nonnegative weights by always expanding the closest unsettled node, using a priority queue for efficiency. Negative weights break Dijkstra greedy choice and require Bellman-Ford instead.</p><p>Minimum spanning trees, built by Kruskal or Prim, connect all nodes at minimum total cost and appear in network design everywhere.</p>',
      },
      {
        id: 'alg-dp',
        title: 'Dynamic Programming',
        description: 'Overlapping subproblems, remembered',
        duration: 55,
        isFree: false,
        terms: [
          ['Dynamic programming', 'Solving problems by combining stored answers to subproblems.'],
          ['Memoisation', 'Caching function results to avoid recomputation.'],
          ['Optimal substructure', 'When an optimal solution contains optimal solutions to subproblems.'],
        ],
        content:
          '<h3>Dynamic Programming</h3><p>Dynamic programming solves problems whose subproblems overlap, storing each answer once instead of recomputing it exponentially many times. Memoisation caches recursive results top-down, while tabulation fills a table bottom-up in dependency order.</p><p>The method needs optimal substructure, meaning an optimal solution contains optimal solutions to its subproblems, as in shortest paths and sequence alignment. Defining the state precisely — what the table entry means — is ninety percent of the work.</p><p>Knapsack, edit distance, and longest common subsequence are the classic training grounds for this way of thinking.</p>',
      },
    ],
  },
  {
    id: 'data-systems',
    title: 'Data and Scalable Systems',
    category: 'Computer Science',
    level: 'Advanced',
    duration: 34,
    rating: 4.8,
    learners: 5270,
    instructor: 'ScholarBot Faculty',
    icon: '🗄️',
    hue: 210,
    description:
      'Relational modelling, transactions, caching, queues, and the architecture of systems that stay up as traffic grows.',
    lessons: [
      {
        id: 'sys-sql',
        title: 'Relational Modelling and SQL',
        description: 'Tables, keys, and joins',
        duration: 50,
        isFree: true,
        terms: [
          ['Primary key', 'A column or set of columns uniquely identifying each row.'],
          ['Join', 'Combining rows from tables based on a related column.'],
          ['Normalisation', 'Organising tables to remove redundancy and update anomalies.'],
        ],
        content:
          '<h3>Relational Modelling and SQL</h3><p>Relational databases store data in tables where each row is identified by a primary key and relationships are expressed with foreign keys. A join combines rows from tables based on related columns, reconstructing connected information at query time.</p><p>Normalisation organises tables to remove redundancy, so each fact is stored once and updates cannot contradict themselves. Deliberate denormalisation is sometimes right for read-heavy workloads, but it should be a measured trade, not an accident.</p><p>Declarative SQL lets the database optimiser choose execution plans, and understanding indexes explains most query performance surprises.</p>',
      },
      {
        id: 'sys-transactions',
        title: 'Transactions and Indexes',
        description: 'Correctness under concurrency',
        duration: 55,
        isFree: false,
        terms: [
          ['ACID', 'Atomicity, consistency, isolation, and durability guarantees of transactions.'],
          ['Index', 'A data structure that speeds lookups at the cost of writes and space.'],
          ['Isolation level', 'How strongly concurrent transactions are shielded from each other.'],
        ],
        content:
          '<h3>Transactions and Indexes</h3><p>Transactions group operations into an atomic unit with ACID guarantees, so a crash mid-transfer cannot debit one account without crediting the other. Isolation levels trade correctness against concurrency, from read committed up to serializable.</p><p>An index is a data structure, usually a B-tree, that speeds lookups and range scans at the cost of write time and space. Connection pooling matters because each database connection is expensive, and hundreds of app instances can exhaust a server that is otherwise idle.</p><p>Most scaling incidents are connection exhaustion or a missing index, not a lack of raw hardware.</p>',
      },
      {
        id: 'sys-cache',
        title: 'Caching and Queues',
        description: 'Absorbing load gracefully',
        duration: 50,
        isFree: false,
        terms: [
          ['Cache', 'A fast store for copies of data that is expensive to recompute or fetch.'],
          ['Cache invalidation', 'Removing or refreshing cached data when the source changes.'],
          ['Message queue', 'A buffer decoupling producers from consumers of work.'],
        ],
        content:
          '<h3>Caching and Queues</h3><p>A cache stores copies of expensive data close to where they are used, and content delivery networks cache at the edge near users. Cache invalidation — knowing when copies are stale — is the hard part, usually solved with short lifetimes and stale-while-revalidate serving.</p><p>Message queues decouple producers from consumers, absorbing traffic spikes and letting slow work happen asynchronously with retries. Rate limiting protects shared resources, returning a clear retry signal instead of collapsing under load.</p><p>Stateless application servers plus shared stores for state is the pattern that lets systems scale horizontally.</p>',
      },
      {
        id: 'sys-scale',
        title: 'Scaling the App Tier',
        description: 'Stateless services and load balancing',
        duration: 45,
        isFree: false,
        terms: [
          ['Stateless service', 'A service keeping no user state between requests, so any instance can serve anyone.'],
          ['Load balancer', 'A component distributing requests across healthy instances.'],
          ['Horizontal scaling', 'Adding more instances rather than bigger machines.'],
        ],
        content:
          '<h3>Scaling the App Tier</h3><p>A stateless service keeps no user state between requests, storing sessions in signed tokens or shared stores, so any instance can serve any request. A load balancer distributes traffic across healthy instances and removes failing ones using health checks.</p><p>Horizontal scaling adds instances instead of bigger machines, and it works only when shared bottlenecks — database connections, rate limits, third-party quotas — are handled with pooling and backpressure. Observability, through logs, metrics, and traces, is what tells you which bottleneck is real.</p><p>Design for failure with timeouts, retries with jitter, and graceful degradation, because at scale something is always failing.</p>',
      },
    ],
  },
];
